import type {AudioFrame} from './frame-stats.ts';

/**
 * Fixed-capacity frame ring. Holds the pre-roll audio that precedes speech
 * onset so the recogniser and the speaker embedder both see the first syllable
 * the VAD only recognised in hindsight.
 */
export class FrameRingBuffer {
  #frames: AudioFrame[] = [];

  constructor(readonly capacity: number) {
    if (capacity <= 0) throw new Error('capacity must be > 0');
  }

  push(frame: AudioFrame): void {
    this.#frames.push(frame);
    if (this.#frames.length > this.capacity) {
      this.#frames.splice(0, this.#frames.length - this.capacity);
    }
  }

  /** Oldest-first snapshot; the buffer keeps its contents. */
  snapshot(): AudioFrame[] {
    return [...this.#frames];
  }

  /** Oldest-first snapshot, leaving the buffer empty. */
  drain(): AudioFrame[] {
    const frames = this.#frames;
    this.#frames = [];
    return frames;
  }

  get size(): number {
    return this.#frames.length;
  }

  clear(): void {
    this.#frames = [];
  }
}
