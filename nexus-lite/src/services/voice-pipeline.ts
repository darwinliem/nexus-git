import type {Tuning} from '../config/tuning.ts';
import {defaultTuning} from '../config/tuning.ts';
import {concatFrames, windowFrames, type AudioFrame} from '../core/audio/frame-stats.ts';
import {VoiceActivityDetector, type SpeechSegment} from '../core/audio/vad.ts';
import {classifyAddressing, type AddressingResult} from '../core/intent/addressing.ts';
import type {LocaleCode} from '../core/intent/lexicon.ts';
import {ConversationWindow} from '../core/session/conversation-window.ts';
import {defaultGatePolicy, evaluateTurn, type GateDecision, type GatePolicy} from '../core/session/turn-gate.ts';
import {SpeakerVerifier, type SpeakerVerification} from '../core/speaker/verifier.ts';
import type {TurnContext} from '../core/transport/protocol.ts';
import {Emitter} from '../core/utils/emitter.ts';
import type {ScopedLogger} from '../core/utils/logger.ts';
import type {AudioCapture, SpeakerEmbedder, SttEngine, TtsEngine} from '../native/types.ts';

export type VoiceSettings = {
  wakePhrase: string;
  locales: LocaleCode[];
  /** Names of people around the user; used to spot speech aimed at them. */
  knownPeople: string[];
  /** Level the owner speaks at when talking to the phone, for near/far field. */
  nearFieldDb: number;
  /** Stop playback as soon as the user starts speaking. */
  bargeIn: boolean;
  /** Speak replies aloud. */
  speakReplies: boolean;
};

export const defaultVoiceSettings: VoiceSettings = {
  wakePhrase: 'hey nexus',
  locales: ['en'],
  knownPeople: [],
  nearFieldDb: -22,
  bargeIn: true,
  speakReplies: true,
};

export type TurnEvaluation = {
  transcript: string;
  decision: GateDecision;
  speaker: SpeakerVerification;
  addressing: AddressingResult;
  segment: Pick<SpeechSegment, 'durationMs' | 'voicedMs' | 'meanDb' | 'peakDb' | 'noiseFloorDb'>;
  at: number;
};

export type PipelineEvents = {
  state: {listening: boolean; calibrating: boolean; speechActive: boolean};
  level: {db: number; thresholdDb: number; speechActive: boolean};
  partial: {text: string};
  /** Every evaluated utterance, whatever the outcome - the Diagnostics feed. */
  evaluated: TurnEvaluation;
  /** Accepted turns, ready to be sent to the node. */
  dispatch: {text: string; context: TurnContext; evaluation: TurnEvaluation};
  /** Turns that need a "did you mean me?" before anything is sent. */
  confirm: TurnEvaluation;
  /** Turns the gate refused, with the reason for the badge on screen. */
  ignored: TurnEvaluation;
  error: {message: string};
};

export type VoicePipelineOptions = {
  capture: AudioCapture;
  stt: SttEngine;
  tts: TtsEngine;
  embedder: SpeakerEmbedder;
  verifier: SpeakerVerifier;
  window?: ConversationWindow;
  tuning?: Tuning;
  policy?: GatePolicy;
  settings?: VoiceSettings;
  now?: () => number;
  logger?: ScopedLogger;
};

/** Sub-segments used for the two-voices-in-one-utterance check. */
const embeddingWindowMs = 600;

/**
 * The listening loop: microphone -> VAD -> speaker verification -> transcript ->
 * addressing -> gate.
 *
 * Two orderings here are deliberate. Verification runs *before* transcription,
 * so a stranger's speech is never even converted to text - it costs less
 * battery and it means other people's conversations leave no transcript on the
 * device. And the gate runs on the transcript, not on the audio, because
 * "was this meant for me?" is a question about language, not about volume.
 */
export class VoicePipeline {
  readonly events = new Emitter<PipelineEvents>();
  readonly window: ConversationWindow;

  readonly #tuning: Tuning;
  readonly #vad: VoiceActivityDetector;
  readonly #now: () => number;
  #settings: VoiceSettings;
  #policy: GatePolicy;
  #listening = false;
  #pushToTalk = false;
  #processing: Promise<void> = Promise.resolve();
  #unsubscribe: (() => void)[] = [];

  constructor(private readonly options: VoicePipelineOptions) {
    this.#tuning = options.tuning ?? defaultTuning;
    this.#settings = options.settings ?? defaultVoiceSettings;
    this.#policy = options.policy ?? defaultGatePolicy;
    this.#now = options.now ?? Date.now;
    this.#vad = new VoiceActivityDetector(this.#tuning.audio);
    this.window = options.window ?? new ConversationWindow(this.#tuning.addressing);
  }

  get listening(): boolean {
    return this.#listening;
  }

  get settings(): VoiceSettings {
    return this.#settings;
  }

  get policy(): GatePolicy {
    return this.#policy;
  }

  updateSettings(settings: Partial<VoiceSettings>): void {
    this.#settings = {...this.#settings, ...settings};
  }

  updatePolicy(policy: Partial<GatePolicy>): void {
    this.#policy = {...this.#policy, ...policy};
  }

  async start(): Promise<void> {
    if (this.#listening) return;
    this.#vad.reset();
    this.#unsubscribe = [
      this.options.capture.events.on('frame', ({frame}) => this.#onFrame(frame)),
      this.options.capture.events.on('error', ({message}) => this.events.emit('error', {message})),
    ];
    await this.options.capture.start({
      sampleRate: this.#tuning.audio.sampleRate,
      frameSize: this.#tuning.audio.frameSize,
    });
    this.#listening = true;
    this.#emitState();
  }

  async stop(): Promise<void> {
    if (!this.#listening) return;
    await this.options.capture.stop();
    for (const off of this.#unsubscribe) off();
    this.#unsubscribe = [];
    this.#listening = false;
    this.#pushToTalk = false;
    this.#vad.reset();
    this.#emitState();
  }

  /** Held button: capture without the wake word and without the addressing gate. */
  beginPushToTalk(): void {
    this.#pushToTalk = true;
    void this.options.tts.stop();
  }

  endPushToTalk(): void {
    if (!this.#pushToTalk) return;
    for (const event of this.#vad.flush()) {
      if (event.type === 'speech-end') this.#enqueue(event.segment, true);
    }
    this.#pushToTalk = false;
  }

  /** Speaks a reply and opens the follow-up window when playback finishes. */
  async speak(text: string): Promise<void> {
    if (!this.#settings.speakReplies) {
      this.window.noteAgentReply(this.#now(), text);
      return;
    }
    await this.options.tts.speak(text, {locale: this.#settings.locales[0] ?? 'en'});
    this.window.noteAgentReply(this.#now(), text);
  }

  /** Records a reply that was shown but not spoken, so follow-ups still work. */
  noteAgentReply(text: string): void {
    this.window.noteAgentReply(this.#now(), text);
  }

  /**
   * Runs a transcript through the gate as if it had been spoken by the enrolled
   * speaker. Used by the Diagnostics screen to explain decisions without
   * anybody having to say anything out loud.
   */
  simulate(transcript: string, meanDb = this.#settings.nearFieldDb): TurnEvaluation {
    const speaker: SpeakerVerification = {
      decision: 'accepted',
      score: 1,
      normalizedScore: 1,
      profileId: 'simulated',
      profileLabel: 'Simulated',
      threshold: 0,
      windowCohesion: 1,
      reasons: ['Simulated utterance.'],
    };
    return this.#judge(transcript, speaker, {durationMs: 1500, voicedMs: 1200, meanDb, peakDb: meanDb + 6, noiseFloorDb: -60}, false);
  }

  #onFrame(frame: AudioFrame): void {
    const events = this.#vad.push(frame);
    this.events.emit('level', {
      db: this.#vad.noiseFloorDb,
      thresholdDb: this.#vad.speechThresholdDb,
      speechActive: this.#vad.isActive,
    });
    if (this.#vad.isActive) this.options.stt.pushFrame?.(frame);

    for (const event of events) {
      switch (event.type) {
        case 'speech-start':
          // Cut playback the moment someone speaks: waiting for verification
          // would mean talking over the user for the length of an utterance.
          if (this.#settings.bargeIn && this.options.tts.speaking) void this.options.tts.stop();
          this.#emitState();
          break;
        case 'speech-end':
          this.#enqueue(event.segment, this.#pushToTalk);
          this.#emitState();
          break;
        case 'speech-discarded':
          this.#emitState();
          break;
      }
    }
  }

  /** Segments are processed one at a time; the recogniser is not re-entrant. */
  #enqueue(segment: SpeechSegment, pushToTalk: boolean): void {
    this.#processing = this.#processing
      .then(() => this.#process(segment, pushToTalk))
      .catch((error: unknown) => {
        const message = error instanceof Error ? error.message : 'voice pipeline failed';
        this.options.logger?.error('segment processing failed', {message});
        this.events.emit('error', {message});
      });
  }

  async #process(segment: SpeechSegment, pushToTalk: boolean): Promise<void> {
    const audio = concatFrames(segment.frames);
    const {sampleRate, frameSize} = this.#tuning.audio;
    const framesPerWindow = Math.max(1, Math.round(embeddingWindowMs / ((frameSize / sampleRate) * 1000)));

    const [segmentEmbedding, windowEmbeddings] = await Promise.all([
      this.options.embedder.embed(audio, sampleRate),
      Promise.all(
        windowFrames(segment.frames, framesPerWindow)
          // Ignore trailing scraps: too little audio to embed meaningfully.
          .filter((window) => window.length >= sampleRate * 0.25)
          .map((window) => this.options.embedder.embed(window, sampleRate)),
      ),
    ]);

    const speaker = this.options.verifier.verify({segment: segmentEmbedding, windows: windowEmbeddings});
    const stats = {
      durationMs: segment.durationMs,
      voicedMs: segment.voicedMs,
      meanDb: segment.meanDb,
      peakDb: segment.peakDb,
      noiseFloorDb: segment.noiseFloorDb,
    };

    // Short-circuit: a voice we refuse to act on is never transcribed.
    if (!pushToTalk && this.#policy.requireSpeakerMatch && (speaker.decision === 'rejected' || speaker.decision === 'mixed')) {
      const evaluation = this.#judge('', speaker, stats, pushToTalk, {skipTranscription: true});
      this.events.emit('evaluated', evaluation);
      this.events.emit('ignored', evaluation);
      return;
    }

    const transcription = await this.options.stt.transcribe(audio, sampleRate);
    const evaluation = this.#judge(transcription.text, speaker, stats, pushToTalk);
    this.events.emit('evaluated', evaluation);

    switch (evaluation.decision.action) {
      case 'dispatch': {
        this.window.noteUserTurn(evaluation.at);
        const context: TurnContext = {
          source: 'voice',
          speakerId: speaker.profileId,
          speakerScore: speaker.score,
          gate: evaluation.decision.code,
          addressingScore: evaluation.addressing.probability,
          locale: this.#settings.locales[0] ?? 'en',
        };
        this.events.emit('dispatch', {text: evaluation.decision.text, context, evaluation});
        break;
      }
      case 'confirm':
        this.events.emit('confirm', evaluation);
        break;
      case 'drop':
        this.events.emit('ignored', evaluation);
        break;
    }
  }

  #judge(
    transcript: string,
    speaker: SpeakerVerification,
    segment: TurnEvaluation['segment'],
    pushToTalk: boolean,
    options: {skipTranscription?: boolean} = {},
  ): TurnEvaluation {
    const at = this.#now();
    const addressing = classifyAddressing(
      {
        transcript,
        at,
        lastAgentReplyAt: this.window.state.lastAgentReplyAt,
        agentAwaitingAnswerSince: this.window.state.agentAwaitingAnswerSince,
        meanDb: segment.meanDb,
        nearFieldDb: this.#settings.nearFieldDb,
        knownPeople: this.#settings.knownPeople,
        wakePhrase: this.#settings.wakePhrase,
        locales: this.#settings.locales,
      },
      this.#tuning.addressing,
    );

    const decision = options.skipTranscription
      ? {
          action: 'drop' as const,
          code: speaker.decision === 'mixed' ? ('speaker-mixed' as const) : ('speaker-mismatch' as const),
          text: '',
          reasons: speaker.reasons,
        }
      : evaluateTurn({
          policy: pushToTalk ? {...this.#policy, mode: 'push-to-talk'} : this.#policy,
          speaker,
          addressing,
          durationMs: segment.durationMs,
          conversationOpen: this.window.isOpen(at) || this.window.isAwaitingAnswer(at),
        });

    return {transcript, decision, speaker, addressing, segment, at};
  }

  #emitState(): void {
    this.events.emit('state', {
      listening: this.#listening,
      calibrating: this.#vad.isCalibrating,
      speechActive: this.#vad.isActive,
    });
  }
}
