/** Speaker embedding produced by the native ECAPA-style encoder. */
export type Embedding = Float32Array;

export function l2Normalize(vector: Embedding): Embedding {
  let sum = 0;
  for (let i = 0; i < vector.length; i++) sum += vector[i]! * vector[i]!;
  const norm = Math.sqrt(sum);
  if (norm === 0) return new Float32Array(vector.length);
  const out = new Float32Array(vector.length);
  for (let i = 0; i < vector.length; i++) out[i] = vector[i]! / norm;
  return out;
}

/**
 * Cosine similarity. Callers pass normalised vectors, but we normalise defensively
 * because a native encoder that changes its output convention would otherwise
 * silently shift every threshold in the app.
 */
export function cosine(a: Embedding, b: Embedding): number {
  if (a.length !== b.length) throw new Error(`embedding length mismatch: ${a.length} vs ${b.length}`);
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i]! * b[i]!;
    normA += a[i]! * a[i]!;
    normB += b[i]! * b[i]!;
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

export function meanVector(vectors: readonly Embedding[]): Embedding {
  if (vectors.length === 0) throw new Error('meanVector needs at least one vector');
  const length = vectors[0]!.length;
  const out = new Float32Array(length);
  for (const vector of vectors) {
    if (vector.length !== length) throw new Error('embedding length mismatch');
    for (let i = 0; i < length; i++) out[i]! += vector[i]!;
  }
  for (let i = 0; i < length; i++) out[i]! /= vectors.length;
  return out;
}

/** Centroid of normalised vectors, itself normalised - the profile's voiceprint. */
export function centroid(vectors: readonly Embedding[]): Embedding {
  return l2Normalize(meanVector(vectors.map(l2Normalize)));
}

/** Exponential centroid update; `weight` is the pull toward the new sample. */
export function updateCentroid(current: Embedding, sample: Embedding, weight: number): Embedding {
  const normalized = l2Normalize(sample);
  const out = new Float32Array(current.length);
  for (let i = 0; i < current.length; i++) {
    out[i] = current[i]! * (1 - weight) + normalized[i]! * weight;
  }
  return l2Normalize(out);
}

export function mean(values: readonly number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

export function stdDev(values: readonly number[]): number {
  if (values.length < 2) return 0;
  const avg = mean(values);
  const variance = values.reduce((sum, value) => sum + (value - avg) ** 2, 0) / (values.length - 1);
  return Math.sqrt(variance);
}

/** Lowest similarity between any two windows - low values mean two voices. */
export function minPairwiseCosine(vectors: readonly Embedding[]): number {
  if (vectors.length < 2) return 1;
  let min = 1;
  for (let i = 0; i < vectors.length; i++) {
    for (let j = i + 1; j < vectors.length; j++) {
      min = Math.min(min, cosine(vectors[i]!, vectors[j]!));
    }
  }
  return min;
}

export function serializeEmbedding(vector: Embedding): number[] {
  return Array.from(vector);
}

export function deserializeEmbedding(values: readonly number[]): Embedding {
  return Float32Array.from(values);
}
