import type {AudioFrame} from '../core/audio/frame-stats.ts';
import {rms, zeroCrossingRate} from '../core/audio/frame-stats.ts';
import {l2Normalize} from '../core/speaker/vector.ts';
import {encodePcm, nativeSpeakerId} from './modules.ts';
import type {EngineInfo, SpeakerEmbedder} from './types.ts';

/** Wraps the on-device speaker encoder (ECAPA-TDNN / WeSpeaker via ONNX Runtime). */
export class NativeSpeakerEmbedder implements SpeakerEmbedder {
  #info: EngineInfo = {kind: 'native', implementation: 'pending', ready: false};
  #dimensions = 192;

  constructor(private readonly module = nativeSpeakerId!) {}

  get info(): EngineInfo {
    return this.#info;
  }

  get dimensions(): number {
    return this.#dimensions;
  }

  async prepare(): Promise<void> {
    const {implementation, dimensions} = await this.module.prepare();
    this.#dimensions = dimensions;
    this.#info = {kind: 'native', implementation, ready: true};
  }

  async embed(audio: AudioFrame, sampleRate: number): Promise<Float32Array> {
    const vector = await this.module.embed(encodePcm(audio), sampleRate);
    return l2Normalize(Float32Array.from(vector));
  }

  async dispose(): Promise<void> {
    this.#info = {...this.#info, ready: false};
    await this.module.dispose();
  }
}

/**
 * Crude signal-shape embedding used when no native encoder is present.
 *
 * It captures loudness and zero-crossing contours across the utterance, which
 * is enough to exercise enrolment, verification and the overlap check end to
 * end - but it is NOT a voiceprint and must never gate anything in production.
 * `EngineInfo.kind === 'mock'` is what the UI uses to say so out loud.
 */
export class MockSpeakerEmbedder implements SpeakerEmbedder {
  readonly info: EngineInfo = {kind: 'mock', implementation: 'signal-shape (not a voiceprint)', ready: true};
  readonly dimensions = 32;

  async prepare(): Promise<void> {
    // Nothing to load.
  }

  async embed(audio: AudioFrame): Promise<Float32Array> {
    const windows = this.dimensions / 2;
    const size = Math.max(1, Math.floor(audio.length / windows));
    const vector = new Float32Array(this.dimensions);
    for (let i = 0; i < windows; i++) {
      const window = audio.subarray(i * size, Math.min(audio.length, (i + 1) * size));
      vector[i] = rms(window);
      vector[windows + i] = zeroCrossingRate(window);
    }
    return l2Normalize(vector);
  }

  async dispose(): Promise<void> {
    // Nothing to release.
  }
}

export function createSpeakerEmbedder(): SpeakerEmbedder {
  return nativeSpeakerId ? new NativeSpeakerEmbedder() : new MockSpeakerEmbedder();
}
