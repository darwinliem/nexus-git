import {NativeEventEmitter} from 'react-native';
import type {AudioFrame} from '../core/audio/frame-stats.ts';
import {Emitter} from '../core/utils/emitter.ts';
import {encodePcm, nativeEventNames, nativeStt} from './modules.ts';
import type {EngineInfo, SttEngine, SttEvents, SttOptions, TranscriptionResult} from './types.ts';

/** Wraps the on-device recogniser (whisper.cpp on iOS, Vosk/whisper on Android). */
export class NativeSttEngine implements SttEngine {
  readonly events = new Emitter<SttEvents>();
  #info: EngineInfo = {kind: 'native', implementation: 'pending', ready: false};
  #subscription: {remove: () => void} | null = null;

  constructor(private readonly module = nativeStt!) {}

  get info(): EngineInfo {
    return this.#info;
  }

  async prepare(options: SttOptions): Promise<void> {
    const {implementation} = await this.module.prepare(options);
    this.#info = {kind: 'native', implementation, ready: true};
    const emitter = new NativeEventEmitter(this.module as never);
    // `NativeEventEmitter` types every payload as `Object`; the shape is the
    // module contract in `docs/native-modules.md`.
    this.#subscription = emitter.addListener(nativeEventNames.sttPartial, (event) => {
      this.events.emit('partial', {text: (event as {text: string}).text});
    });
  }

  async transcribe(audio: AudioFrame, sampleRate: number): Promise<TranscriptionResult> {
    const startedAt = Date.now();
    const result = await this.module.transcribe(encodePcm(audio), sampleRate);
    return {...result, durationMs: Date.now() - startedAt};
  }

  pushFrame(frame: AudioFrame): void {
    this.module.pushFrame(encodePcm(frame));
  }

  async dispose(): Promise<void> {
    this.#subscription?.remove();
    this.#subscription = null;
    this.#info = {...this.#info, ready: false};
    await this.module.dispose();
  }
}

/**
 * Stand-in recogniser for Expo Go, the simulator and tests.
 *
 * It cannot transcribe audio, so it replays a scripted queue instead - which is
 * also how the Diagnostics screen's "simulate an utterance" button drives the
 * whole gate without anyone having to speak.
 */
export class MockSttEngine implements SttEngine {
  readonly events = new Emitter<SttEvents>();
  readonly info: EngineInfo = {kind: 'mock', implementation: 'scripted', ready: true};
  #queue: string[] = [];

  enqueue(...transcripts: string[]): void {
    this.#queue.push(...transcripts);
  }

  async prepare(): Promise<void> {
    // Nothing to load.
  }

  async transcribe(audio: AudioFrame, sampleRate: number): Promise<TranscriptionResult> {
    const durationMs = Math.round((audio.length / sampleRate) * 1000);
    const text = this.#queue.shift() ?? '';
    return {text, confidence: text ? 0.9 : 0, locale: 'mock', durationMs};
  }

  async dispose(): Promise<void> {
    this.#queue = [];
  }
}

export function createSttEngine(): SttEngine {
  return nativeStt ? new NativeSttEngine() : new MockSttEngine();
}
