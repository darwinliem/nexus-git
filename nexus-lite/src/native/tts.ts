import {NativeEventEmitter} from 'react-native';
import {Emitter} from '../core/utils/emitter.ts';
import {createIdFactory} from '../core/utils/ids.ts';
import {nativeEventNames, nativeTts} from './modules.ts';
import type {EngineInfo, SpeakOptions, TtsEngine, TtsEvents} from './types.ts';

/** Wraps the on-device synthesiser (Piper, or the platform voice as a fallback). */
export class NativeTtsEngine implements TtsEngine {
  readonly events = new Emitter<TtsEvents>();
  #info: EngineInfo = {kind: 'native', implementation: 'pending', ready: false};
  #speaking = false;
  #nextId = createIdFactory('utt');
  #subscriptions: {remove: () => void}[] = [];

  constructor(private readonly module = nativeTts!) {}

  get info(): EngineInfo {
    return this.#info;
  }

  get speaking(): boolean {
    return this.#speaking;
  }

  async prepare(options: SpeakOptions = {}): Promise<void> {
    const {implementation} = await this.module.prepare({
      ...(options.locale ? {locale: options.locale} : {}),
      ...(options.voice ? {voice: options.voice} : {}),
    });
    this.#info = {kind: 'native', implementation, ready: true};
    const emitter = new NativeEventEmitter(this.module as never);
    this.#subscriptions = [
      emitter.addListener(nativeEventNames.ttsStart, (event) => {
        this.#speaking = true;
        this.events.emit('start', event as {utteranceId: string});
      }),
      emitter.addListener(nativeEventNames.ttsDone, (event) => {
        this.#speaking = false;
        this.events.emit('done', event as {utteranceId: string; interrupted: boolean});
      }),
    ];
  }

  async speak(text: string, options: SpeakOptions = {}): Promise<void> {
    const utteranceId = this.#nextId();
    this.#speaking = true;
    try {
      await this.module.speak(utteranceId, text, {
        ...(options.rate === undefined ? {} : {rate: options.rate}),
        ...(options.pitch === undefined ? {} : {pitch: options.pitch}),
        ...(options.voice ? {voice: options.voice} : {}),
      });
    } finally {
      this.#speaking = false;
    }
  }

  async stop(): Promise<void> {
    await this.module.stop();
    this.#speaking = false;
  }

  async dispose(): Promise<void> {
    for (const subscription of this.#subscriptions) subscription.remove();
    this.#subscriptions = [];
    await this.module.dispose();
  }
}

/**
 * Silent synthesiser: it takes the time real speech would take, so barge-in and
 * follow-up windows behave the same way they will on a device.
 */
export class MockTtsEngine implements TtsEngine {
  readonly events = new Emitter<TtsEvents>();
  readonly info: EngineInfo = {kind: 'mock', implementation: 'silent', ready: true};
  #speaking = false;
  #nextId = createIdFactory('utt');
  #timer: ReturnType<typeof setTimeout> | null = null;
  #resolve: (() => void) | null = null;

  constructor(private readonly msPerCharacter = 45) {}

  get speaking(): boolean {
    return this.#speaking;
  }

  async prepare(): Promise<void> {
    // Nothing to load.
  }

  speak(text: string): Promise<void> {
    const utteranceId = this.#nextId();
    this.#speaking = true;
    this.events.emit('start', {utteranceId});
    return new Promise<void>((resolve) => {
      this.#resolve = resolve;
      this.#timer = setTimeout(() => {
        this.#finish(utteranceId, false);
      }, Math.min(8000, text.length * this.msPerCharacter));
    });
  }

  async stop(): Promise<void> {
    if (!this.#speaking) return;
    this.#finish('interrupted', true);
  }

  async dispose(): Promise<void> {
    await this.stop();
  }

  #finish(utteranceId: string, interrupted: boolean): void {
    if (this.#timer) clearTimeout(this.#timer);
    this.#timer = null;
    this.#speaking = false;
    this.events.emit('done', {utteranceId, interrupted});
    this.#resolve?.();
    this.#resolve = null;
  }
}

export function createTtsEngine(): TtsEngine {
  return nativeTts ? new NativeTtsEngine() : new MockTtsEngine();
}
