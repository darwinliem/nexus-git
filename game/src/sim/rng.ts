// Deterministic PRNG (mulberry32). Small, fast, and reproducible across
// client and server so the same seed always yields the same battle outcome.

export interface Rng {
  seed: number;
  next(): number; // float in [0, 1)
  int(maxExclusive: number): number;
  pick<T>(items: readonly T[]): T;
}

// A mutable RNG whose entire state is a single uint32 seed. Serialize `seed`
// to persist/replay a match; there is no hidden state.
export function createRng(seed: number): Rng {
  let state = seed >>> 0;
  const rng: Rng = {
    get seed() {
      return state;
    },
    set seed(v: number) {
      state = v >>> 0;
    },
    next() {
      state = (state + 0x6d2b79f5) >>> 0;
      let t = state;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
    int(maxExclusive: number) {
      return Math.floor(rng.next() * maxExclusive);
    },
    pick<T>(items: readonly T[]): T {
      return items[rng.int(items.length)]!;
    },
  };
  return rng;
}
