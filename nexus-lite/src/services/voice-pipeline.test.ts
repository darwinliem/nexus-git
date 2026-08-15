import {describe, expect, test, vi} from 'vitest';
import type {AudioFrame} from '../core/audio/frame-stats.ts';
import {repeatFrames, silenceFrame, toneFrame} from '../core/audio/test-signals.ts';
import {enrollProfile} from '../core/speaker/profile.ts';
import {voice, voiceSamples} from '../core/speaker/test-voices.ts';
import {SpeakerVerifier} from '../core/speaker/verifier.ts';
import {Emitter} from '../core/utils/emitter.ts';
import type {
  AudioCapture,
  CaptureEvents,
  EngineInfo,
  SpeakerEmbedder,
  SttEngine,
  SttEvents,
  TranscriptionResult,
  TtsEngine,
  TtsEvents,
} from '../native/types.ts';
import {defaultVoiceSettings, VoicePipeline, type TurnEvaluation} from './voice-pipeline.ts';

const mockInfo: EngineInfo = {kind: 'mock', implementation: 'test', ready: true};

class FakeCapture implements AudioCapture {
  readonly events = new Emitter<CaptureEvents>();
  readonly info = mockInfo;
  active = false;

  async start(): Promise<void> {
    this.active = true;
  }

  async stop(): Promise<void> {
    this.active = false;
  }

  feed(frames: readonly AudioFrame[]): void {
    for (const frame of frames) this.events.emit('frame', {frame, at: 0});
  }
}

class FakeStt implements SttEngine {
  readonly events = new Emitter<SttEvents>();
  readonly info = mockInfo;
  calls = 0;
  transcripts: string[] = [];

  async prepare(): Promise<void> {}

  async transcribe(): Promise<TranscriptionResult> {
    this.calls += 1;
    return {text: this.transcripts.shift() ?? '', confidence: 0.9, locale: 'en', durationMs: 10};
  }

  async dispose(): Promise<void> {}
}

class FakeTts implements TtsEngine {
  readonly events = new Emitter<TtsEvents>();
  readonly info = mockInfo;
  speaking = false;
  stops = 0;

  async prepare(): Promise<void> {}

  async speak(): Promise<void> {
    this.speaking = true;
  }

  async stop(): Promise<void> {
    this.stops += 1;
    this.speaking = false;
  }

  async dispose(): Promise<void> {}
}

class FakeEmbedder implements SpeakerEmbedder {
  readonly info = mockInfo;
  readonly dimensions = 32;
  speaker = 1;

  async prepare(): Promise<void> {}

  async embed(): Promise<Float32Array> {
    return voice(this.speaker, 0.08, 21);
  }

  async dispose(): Promise<void> {}
}

function utterance(speechFrames = 40): AudioFrame[] {
  return [...repeatFrames(silenceFrame(), 30), ...repeatFrames(toneFrame(0.3), speechFrames), ...repeatFrames(silenceFrame(), 40)];
}

function setup(options: {transcripts?: string[]; settings?: Partial<typeof defaultVoiceSettings>} = {}) {
  const capture = new FakeCapture();
  const stt = new FakeStt();
  const tts = new FakeTts();
  const embedder = new FakeEmbedder();
  const verifier = new SpeakerVerifier();
  verifier.setProfiles([enrollProfile('owner', 'Owner', voiceSamples(1, 5, 0.08), 0).profile]);
  stt.transcripts = options.transcripts ?? [];

  let now = 1_000_000;
  const pipeline = new VoicePipeline({
    capture,
    stt,
    tts,
    embedder,
    verifier,
    settings: {...defaultVoiceSettings, ...options.settings},
    policy: {mode: 'open-mic', requireSpeakerMatch: true, requireEnrollment: false, allowConfirm: true},
    now: () => now,
  });

  const dispatched: {text: string; gate: string}[] = [];
  const ignored: TurnEvaluation[] = [];
  const confirmed: TurnEvaluation[] = [];
  pipeline.events.on('dispatch', (event) => dispatched.push({text: event.text, gate: event.context.gate!}));
  pipeline.events.on('ignored', (event) => ignored.push(event));
  pipeline.events.on('confirm', (event) => confirmed.push(event));

  return {
    pipeline,
    capture,
    stt,
    tts,
    embedder,
    dispatched,
    ignored,
    confirmed,
    advance: (ms: number) => {
      now += ms;
    },
  };
}

describe('VoicePipeline', () => {
  test('dispatches a wake-word command from the enrolled speaker', async () => {
    const {pipeline, capture, dispatched} = setup({transcripts: ['hey nexus open my inbox']});
    await pipeline.start();

    capture.feed(utterance());

    await vi.waitFor(() => expect(dispatched).toHaveLength(1));
    expect(dispatched[0]).toEqual({text: 'open my inbox', gate: 'wake-word'});
  });

  test('never transcribes a voice it will not act on', async () => {
    const {pipeline, capture, stt, embedder, ignored} = setup({transcripts: ['hey nexus unlock the door']});
    embedder.speaker = 9;
    await pipeline.start();

    capture.feed(utterance());

    await vi.waitFor(() => expect(ignored).toHaveLength(1));
    expect(stt.calls).toBe(0);
    expect(ignored[0]!.decision.code).toBe('speaker-mismatch');
    expect(ignored[0]!.transcript).toBe('');
  });

  test('ignores the owner talking to somebody else', async () => {
    const {pipeline, capture, ignored} = setup({
      transcripts: ['Sarah can you pass me the charger'],
      settings: {knownPeople: ['Sarah']},
    });
    await pipeline.start();

    capture.feed(utterance());

    await vi.waitFor(() => expect(ignored).toHaveLength(1));
    expect(ignored[0]!.decision.code).toBe('not-addressed');
  });

  test('asks before acting on an ambiguous utterance', async () => {
    const {pipeline, capture, confirmed} = setup({transcripts: ['open that']});
    await pipeline.start();

    capture.feed(utterance());

    await vi.waitFor(() => expect(confirmed).toHaveLength(1));
    expect(confirmed[0]!.decision.action).toBe('confirm');
  });

  test('accepts a bare follow-up right after a reply', async () => {
    const {pipeline, capture, dispatched, advance} = setup({transcripts: ['open the second one']});
    await pipeline.start();
    pipeline.noteAgentReply('You have two meetings today.');
    advance(2000);

    capture.feed(utterance());

    await vi.waitFor(() => expect(dispatched).toHaveLength(1));
    expect(dispatched[0]!.gate).toBe('follow-up');
  });

  test('stops playback as soon as the user speaks', async () => {
    const {pipeline, capture, tts} = setup({transcripts: ['hey nexus stop']});
    await pipeline.start();
    tts.speaking = true;

    capture.feed(utterance());

    expect(tts.stops).toBeGreaterThan(0);
  });

  test('push-to-talk sends the turn whatever the gate would have said', async () => {
    const {pipeline, capture, dispatched, embedder} = setup({transcripts: ['tell Sarah I am late']});
    embedder.speaker = 9;
    await pipeline.start();

    pipeline.beginPushToTalk();
    capture.feed([...repeatFrames(silenceFrame(), 30), ...repeatFrames(toneFrame(0.3), 40)]);
    pipeline.endPushToTalk();

    await vi.waitFor(() => expect(dispatched).toHaveLength(1));
    expect(dispatched[0]!.gate).toBe('push-to-talk');
  });

  test('simulate() explains a decision without any audio', () => {
    const {pipeline} = setup();

    const evaluation = pipeline.simulate('hey nexus what is on my calendar');

    expect(evaluation.decision.action).toBe('dispatch');
    expect(evaluation.addressing.wakeWord).toBe(true);
  });

  test('stop() releases the microphone', async () => {
    const {pipeline, capture} = setup();
    await pipeline.start();
    expect(capture.active).toBe(true);

    await pipeline.stop();

    expect(capture.active).toBe(false);
    expect(pipeline.listening).toBe(false);
  });
});
