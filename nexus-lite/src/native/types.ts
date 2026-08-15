import type {Emitter} from '../core/utils/emitter.ts';
import type {AudioFrame} from '../core/audio/frame-stats.ts';
import type {DeviceKeyMaterial} from '../core/identity/device-identity.ts';

/**
 * Contracts every on-device engine implements.
 *
 * Nexus Lite never sends audio anywhere: speech recognition, synthesis and
 * speaker embedding all run locally, and the mesh only ever carries text. Each
 * interface therefore has two implementations - a native module (see
 * `docs/native-modules.md`) and a JS mock that keeps the app usable in Expo Go
 * and under test.
 */

export type EngineKind = 'native' | 'mock';

export type EngineInfo = {
  kind: EngineKind;
  /** Model or platform implementation actually in use, for the Settings screen. */
  implementation: string;
  ready: boolean;
};

export type SttOptions = {
  locale: string;
  /** Optional path to a bundled model directory (whisper.cpp / Vosk). */
  modelPath?: string;
};

export type TranscriptionResult = {
  text: string;
  confidence: number;
  locale: string;
  durationMs: number;
};

export type SttEvents = {
  /** Interim text while an utterance is still in progress. */
  partial: {text: string};
};

export type SttEngine = {
  readonly info: EngineInfo;
  readonly events: Emitter<SttEvents>;
  prepare(options: SttOptions): Promise<void>;
  /** Transcribes one closed utterance. Audio never leaves the device. */
  transcribe(audio: AudioFrame, sampleRate: number): Promise<TranscriptionResult>;
  /** Streams frames for interim results while the user is still speaking. */
  pushFrame?(frame: AudioFrame): void;
  dispose(): Promise<void>;
};

export type SpeakOptions = {
  locale?: string;
  voice?: string;
  rate?: number;
  pitch?: number;
};

export type TtsEvents = {
  start: {utteranceId: string};
  done: {utteranceId: string; interrupted: boolean};
};

export type TtsEngine = {
  readonly info: EngineInfo;
  readonly events: Emitter<TtsEvents>;
  readonly speaking: boolean;
  prepare(options: SpeakOptions): Promise<void>;
  /** Resolves when playback finishes or is interrupted by `stop`. */
  speak(text: string, options?: SpeakOptions): Promise<void>;
  stop(): Promise<void>;
  dispose(): Promise<void>;
};

export type SpeakerEmbedder = {
  readonly info: EngineInfo;
  readonly dimensions: number;
  prepare(): Promise<void>;
  embed(audio: AudioFrame, sampleRate: number): Promise<Float32Array>;
  dispose(): Promise<void>;
};

export type CaptureEvents = {
  frame: {frame: AudioFrame; at: number};
  error: {message: string};
};

export type AudioCapture = {
  readonly info: EngineInfo;
  readonly events: Emitter<CaptureEvents>;
  readonly active: boolean;
  start(options: {sampleRate: number; frameSize: number}): Promise<void>;
  stop(): Promise<void>;
};

export type Keystore = {
  readonly info: EngineInfo;
  /** Creates the device key on first call, returns the existing one after. */
  ensureDeviceKey(alias: string): Promise<DeviceKeyMaterial>;
  /** Signs a control-plane challenge with the non-extractable private key. */
  sign(alias: string, payload: string): Promise<string>;
};

export type Engines = {
  stt: SttEngine;
  tts: TtsEngine;
  embedder: SpeakerEmbedder;
  capture: AudioCapture;
  keystore: Keystore;
};
