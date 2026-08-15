export type BackoffOptions = {
  minMs: number;
  maxMs: number;
  factor: number;
  /** Fraction of the delay applied as +/- jitter, e.g. 0.3 = +/-30%. */
  jitter: number;
  /** Injectable for deterministic tests. */
  random?: () => number;
};

/** Exponential backoff with symmetric jitter, used by the mesh reconnect loop. */
export class Backoff {
  #attempt = 0;
  readonly #options: Required<BackoffOptions>;

  constructor(options: BackoffOptions) {
    this.#options = {random: Math.random, ...options};
  }

  get attempt(): number {
    return this.#attempt;
  }

  next(): number {
    const {minMs, maxMs, factor, jitter, random} = this.#options;
    const raw = Math.min(maxMs, minMs * factor ** this.#attempt);
    this.#attempt += 1;
    const spread = raw * jitter;
    const delay = raw + (random() * 2 - 1) * spread;
    return Math.max(0, Math.round(Math.min(maxMs, delay)));
  }

  reset(): void {
    this.#attempt = 0;
  }
}
