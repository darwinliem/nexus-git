import {l2Normalize, type Embedding} from './vector.ts';

/**
 * Deterministic stand-in for the native speaker encoder: a per-speaker
 * direction plus independent per-utterance noise. `jitter` models how much a
 * voice moves between recordings (a cold, a different mic, a noisy room).
 */
export function voice(speaker: number, jitter = 0, utterance = 0, dimensions = 32): Embedding {
  const vector = new Float32Array(dimensions);
  let state = (speaker * 7919 + utterance * 104729 + 13) % 2147483648;
  for (let i = 0; i < dimensions; i++) {
    state = (state * 1103515245 + 12345) % 2147483648;
    vector[i] = Math.sin(speaker + i * 0.7) + ((state / 2147483648) * 2 - 1) * jitter;
  }
  return l2Normalize(vector);
}

/** `count` recordings of the same speaker, each with its own noise. */
export function voiceSamples(speaker: number, count: number, jitter: number): Embedding[] {
  return Array.from({length: count}, (_, i) => voice(speaker, jitter, i + 1));
}
