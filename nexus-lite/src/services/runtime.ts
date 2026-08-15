import {defaultTuning} from '../config/tuning.ts';
import type {NodeBinding} from '../core/control/types.ts';
import {enrollProfile, type EnrollmentResult} from '../core/speaker/profile.ts';
import type {Embedding} from '../core/speaker/vector.ts';
import {SpeakerVerifier} from '../core/speaker/verifier.ts';
import {discoverNode, type EndpointCandidate} from '../core/transport/discovery.ts';
import {MeshClient} from '../core/transport/mesh-client.ts';
import type {TurnContext} from '../core/transport/protocol.ts';
import {createSessionIdFactory} from '../core/utils/ids.ts';
import {appLogger} from '../core/utils/logger.ts';
import {getEngines} from '../native/index.ts';
import {devicePlatform} from '../native/modules.ts';
import {useChatStore} from '../stores/chat-store.ts';
import {useSessionStore} from '../stores/session-store.ts';
import {useSettingsStore} from '../stores/settings-store.ts';
import {useVoiceStore} from '../stores/voice-store.ts';
import {EnrollmentRecorder} from './enrollment.ts';
import {createProber, rnSocketFactory} from './platform.ts';
import {readJson, storageKeys, writeJson} from './storage.ts';
import {VoicePipeline} from './voice-pipeline.ts';

const log = appLogger.scoped('runtime');
const nextTurnId = createSessionIdFactory('turn', Date.now());

const engines = getEngines();
const verifier = new SpeakerVerifier(defaultTuning.speaker);
const pipeline = new VoicePipeline({
  capture: engines.capture,
  stt: engines.stt,
  tts: engines.tts,
  embedder: engines.embedder,
  verifier,
  logger: log,
});
const enrollmentRecorder = new EnrollmentRecorder(engines.capture, engines.embedder);

let mesh: MeshClient | null = null;
let boundNodeId: string | null = null;

export const runtime = {pipeline, verifier, engines, enrollmentRecorder};

/**
 * Composition root.
 *
 * Everything the app can do is wired here: stores hold state, the pipeline and
 * the mesh client produce events, and this module is the only place that knows
 * about both. Screens call these functions and read the stores.
 */
export async function bootstrap(): Promise<void> {
  await Promise.all([
    useSettingsStore.getState().hydrate(),
    useSessionStore.getState().hydrate(),
    useVoiceStore.getState().hydrate(),
    useChatStore.getState().hydrate(),
  ]);

  applySettings();
  verifier.setProfiles(useVoiceStore.getState().profiles);
  wirePipeline();

  useSettingsStore.subscribe(applySettings);
  useVoiceStore.subscribe((state) => verifier.setProfiles(state.profiles));

  await prepareEngines();
}

async function prepareEngines(): Promise<void> {
  const {voice} = useSettingsStore.getState();
  const locale = voice.locales[0] ?? 'en';
  const results = await Promise.allSettled([
    engines.stt.prepare({locale}),
    engines.tts.prepare({locale}),
    engines.embedder.prepare(),
  ]);
  for (const result of results) {
    if (result.status === 'rejected') log.warn('engine failed to prepare', {reason: String(result.reason)});
  }
}

function applySettings(): void {
  const {voice, policy} = useSettingsStore.getState();
  pipeline.updateSettings(voice);
  pipeline.updatePolicy(policy);
}

function wirePipeline(): void {
  const voiceStore = useVoiceStore.getState();

  pipeline.events.on('state', (state) => useVoiceStore.getState().setRuntime(state));
  pipeline.events.on('level', ({db, thresholdDb, speechActive}) =>
    useVoiceStore.getState().setRuntime({levelDb: db, thresholdDb, speechActive}),
  );
  pipeline.events.on('partial', ({text}) => useVoiceStore.getState().setRuntime({partial: text}));
  pipeline.events.on('error', ({message}) => useVoiceStore.getState().setRuntime({error: message}));

  pipeline.events.on('evaluated', (evaluation) => {
    useVoiceStore.getState().recordEvaluation(evaluation);
    useVoiceStore.getState().setRuntime({partial: ''});
  });
  pipeline.events.on('dispatch', ({text, context}) => sendTurn(text, context));
  pipeline.events.on('confirm', (evaluation) => useVoiceStore.getState().setPendingConfirmation(evaluation));

  voiceStore.setRuntime({listening: false});
}

/* -------------------------------------------------------------------------- */
/* Node connection                                                            */
/* -------------------------------------------------------------------------- */

/**
 * Connects to the bound node, choosing the fastest of its mesh addresses. The
 * chosen address is remembered so the next launch dials it first.
 */
export async function connectToNode(): Promise<void> {
  const {binding, device} = useSessionStore.getState();
  if (!binding || !device) return;
  if (mesh && boundNodeId === binding.nodeId) {
    mesh.connect();
    return;
  }

  disconnectFromNode();

  const endpoint = await chooseEndpoint(binding);
  if (!endpoint) {
    useChatStore.getState().setStatus('backoff', 'No mesh address answered - is the node awake?');
    return;
  }

  mesh = new MeshClient({
    endpoint,
    credentials: {
      orgId: binding.orgId,
      nodeId: binding.nodeId,
      deviceId: device.deviceId,
      deviceToken: binding.deviceToken,
    },
    client: {name: 'Nexus Lite', version: '0.1.0', platform: devicePlatform()},
    socketFactory: rnSocketFactory,
  });
  boundNodeId = binding.nodeId;
  wireMesh(mesh);

  const storedOutbox = await readJson<{entries: never[]}>(storageKeys.outbox, {entries: []});
  mesh.restoreOutbox(storedOutbox.entries);
  mesh.connect();
}

export function disconnectFromNode(): void {
  mesh?.close();
  mesh = null;
  boundNodeId = null;
  useChatStore.getState().setNode(null);
}

async function chooseEndpoint(binding: NodeBinding): Promise<string | null> {
  const candidates: EndpointCandidate[] = binding.endpoints.map((endpoint, index) => ({
    endpoint,
    label: index === 0 ? 'Primary' : `Alternate ${index}`,
    source: 'binding',
  }));
  const {chosen} = await discoverNode(candidates, {
    prober: createProber(),
    timeoutMs: defaultTuning.transport.probeTimeoutMs,
    sticky: binding.endpoints[0] ?? null,
  });
  // Fall back to the first advertised address: the node may block health probes
  // while still accepting an authenticated socket.
  return chosen?.endpoint ?? binding.endpoints[0] ?? null;
}

function wireMesh(client: MeshClient): void {
  const chat = () => useChatStore.getState();

  client.events.on('status', ({status, detail}) => chat().setStatus(status, detail));
  client.events.on('ready', (session) => {
    chat().setNode(session);
    chat().setQueuedCount(client.pending.length);
  });
  // The message itself is added by `sendTurn`; this only tracks the backlog.
  client.events.on('queued', ({size}) => chat().setQueuedCount(size));
  client.events.on('delta', ({turnId, text}) => chat().apply({type: 'delta', turnId, text, at: Date.now()}));
  client.events.on('done', ({turnId, text, endedWithQuestion}) => {
    chat().apply({type: 'done', turnId, text, at: Date.now()});
    chat().setQueuedCount(client.pending.length);
    void persistOutbox();
    // A reply that ends in a question keeps the follow-up window open longer.
    void speakReply(endedWithQuestion ? `${text}?` : text);
  });
  client.events.on('error', ({turnId, message}) => {
    if (turnId) chat().apply({type: 'failed', turnId, message, at: Date.now()});
    else chat().setStatus(client.status, message);
  });
  client.events.on('notice', ({level, message}) => {
    chat().apply({type: 'system', id: `notice-${Date.now()}`, text: message, at: Date.now()});
    if (level === 'warn') log.warn('node notice', {message});
    else log.info('node notice', {message});
  });
  client.events.on('dropped', ({entries}) => {
    for (const entry of entries) {
      chat().apply({type: 'failed', turnId: entry.turnId, message: 'Gave up after repeated failures.', at: Date.now()});
    }
    chat().setQueuedCount(client.pending.length);
  });
}

async function persistOutbox(): Promise<void> {
  if (!mesh) return;
  await writeJson(storageKeys.outbox, {entries: mesh.pending});
}

async function speakReply(text: string): Promise<void> {
  if (!text.trim()) return;
  try {
    await pipeline.speak(text);
  } catch (error) {
    log.warn('speech synthesis failed', {reason: String(error)});
  }
}

/* -------------------------------------------------------------------------- */
/* Turns                                                                      */
/* -------------------------------------------------------------------------- */

function sendTurn(text: string, context: TurnContext): void {
  const trimmed = text.trim();
  if (!trimmed) return;
  const chat = useChatStore.getState();

  if (!mesh) {
    chat.apply({type: 'system', id: `no-node-${Date.now()}`, text: 'No Nexus Node bound yet.', at: Date.now()});
    return;
  }

  const turnId = nextTurnId();
  const {queued} = mesh.sendTurn(trimmed, context, turnId);
  chat.apply({
    type: 'user-turn',
    turnId,
    text: trimmed,
    at: Date.now(),
    source: context.source,
    queued,
    ...(context.gate ? {gate: context.gate} : {}),
  });
  chat.setQueuedCount(mesh.pending.length);
  void persistOutbox();
}

export function sendText(text: string): void {
  sendTurn(text, {source: 'text', locale: useSettingsStore.getState().voice.locales[0] ?? 'en'});
}

export function cancelActiveTurn(): void {
  const {activeTurnId} = useChatStore.getState();
  if (!activeTurnId || !mesh) return;
  mesh.cancel(activeTurnId);
  useChatStore.getState().apply({type: 'cancelled', turnId: activeTurnId, at: Date.now()});
}

/** Sends an utterance the gate was unsure about, after the user confirms it. */
export function confirmPendingUtterance(accept: boolean): void {
  const pending = useVoiceStore.getState().pendingConfirmation;
  useVoiceStore.getState().setPendingConfirmation(null);
  if (!pending || !accept) return;
  sendTurn(pending.decision.text, {
    source: 'voice',
    speakerId: pending.speaker.profileId,
    speakerScore: pending.speaker.score,
    gate: 'confirmed',
    addressingScore: pending.addressing.probability,
  });
}

/* -------------------------------------------------------------------------- */
/* Listening                                                                  */
/* -------------------------------------------------------------------------- */

export async function startListening(): Promise<void> {
  await pipeline.start();
}

export async function stopListening(): Promise<void> {
  await pipeline.stop();
}

export function beginPushToTalk(): void {
  pipeline.beginPushToTalk();
}

export function endPushToTalk(): void {
  pipeline.endPushToTalk();
}

/* -------------------------------------------------------------------------- */
/* Voice enrolment                                                            */
/* -------------------------------------------------------------------------- */

export async function withMicrophone<T>(action: () => Promise<T>): Promise<T> {
  const wasListening = pipeline.listening;
  if (wasListening) await pipeline.stop();
  await engines.capture.start({sampleRate: defaultTuning.audio.sampleRate, frameSize: defaultTuning.audio.frameSize});
  try {
    return await action();
  } finally {
    await engines.capture.stop();
    if (wasListening) await pipeline.start();
  }
}

export async function enrollSpeaker(label: string, samples: readonly Embedding[]): Promise<EnrollmentResult> {
  const result = enrollProfile('owner', label, samples, Date.now(), defaultTuning.speaker);
  await useVoiceStore.getState().saveProfiles([result.profile]);
  verifier.setProfiles([result.profile]);
  await useSessionStore.getState().markVoiceEnrolled(true);
  return result;
}

export async function clearSpeakerEnrollment(): Promise<void> {
  await useVoiceStore.getState().clearProfiles();
  verifier.setProfiles([]);
  await useSessionStore.getState().markVoiceEnrolled(false);
}
