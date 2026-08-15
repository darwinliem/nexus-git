import {NativeEventEmitter} from 'react-native';
import {Emitter} from '../core/utils/emitter.ts';
import {decodePcm, nativeCapture, nativeEventNames} from './modules.ts';
import type {AudioCapture, CaptureEvents, EngineInfo} from './types.ts';

/** Microphone stream from the native recorder, delivered as fixed-size frames. */
export class NativeAudioCapture implements AudioCapture {
  readonly events = new Emitter<CaptureEvents>();
  readonly info: EngineInfo = {kind: 'native', implementation: 'platform recorder', ready: true};
  #active = false;
  #subscriptions: {remove: () => void}[] = [];

  constructor(private readonly module = nativeCapture!) {}

  get active(): boolean {
    return this.#active;
  }

  async start(options: {sampleRate: number; frameSize: number}): Promise<void> {
    if (this.#active) return;
    const emitter = new NativeEventEmitter(this.module as never);
    this.#subscriptions = [
      emitter.addListener(nativeEventNames.captureFrame, (event) => {
        const {pcm, at} = event as {pcm: string; at: number};
        this.events.emit('frame', {frame: decodePcm(pcm), at});
      }),
      emitter.addListener(nativeEventNames.captureError, (event) => {
        this.events.emit('error', event as {message: string});
      }),
    ];
    await this.module.start(options);
    this.#active = true;
  }

  async stop(): Promise<void> {
    if (!this.#active) return;
    await this.module.stop();
    for (const subscription of this.#subscriptions) subscription.remove();
    this.#subscriptions = [];
    this.#active = false;
  }
}

/** Emits room tone on a timer so the pipeline can run without a microphone. */
export class MockAudioCapture implements AudioCapture {
  readonly events = new Emitter<CaptureEvents>();
  readonly info: EngineInfo = {kind: 'mock', implementation: 'silent frames', ready: true};
  #active = false;
  #timer: ReturnType<typeof setInterval> | null = null;

  get active(): boolean {
    return this.#active;
  }

  async start(options: {sampleRate: number; frameSize: number}): Promise<void> {
    if (this.#active) return;
    this.#active = true;
    const frameMs = (options.frameSize / options.sampleRate) * 1000;
    this.#timer = setInterval(() => {
      const frame = new Float32Array(options.frameSize);
      for (let i = 0; i < frame.length; i++) frame[i] = (i % 7) * 1e-5;
      this.events.emit('frame', {frame, at: Date.now()});
    }, frameMs);
  }

  async stop(): Promise<void> {
    if (this.#timer) clearInterval(this.#timer);
    this.#timer = null;
    this.#active = false;
  }

  /** Feeds recorded or synthesised audio through the pipeline by hand. */
  inject(frames: readonly Float32Array[]): void {
    for (const frame of frames) this.events.emit('frame', {frame, at: Date.now()});
  }
}

export function createAudioCapture(): AudioCapture {
  return nativeCapture ? new NativeAudioCapture() : new MockAudioCapture();
}
