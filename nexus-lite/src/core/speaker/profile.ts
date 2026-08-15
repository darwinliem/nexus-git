import type {SpeakerTuning} from '../../config/tuning.ts';
import {defaultTuning} from '../../config/tuning.ts';
import {
  centroid,
  cosine,
  deserializeEmbedding,
  l2Normalize,
  mean,
  serializeEmbedding,
  stdDev,
  updateCentroid,
  type Embedding,
} from './vector.ts';

export type SpeakerProfile = {
  id: string;
  label: string;
  createdAt: number;
  updatedAt: number;
  /** Normalised voiceprint. */
  centroid: Embedding;
  /** Similarity floor calibrated from enrolment, clamped to the tuning window. */
  threshold: number;
  /** Enrolment statistics, surfaced in the UI so a weak enrolment is visible. */
  enrollment: {
    samples: number;
    meanSimilarity: number;
    stdSimilarity: number;
  };
  /** Sample embeddings kept for re-calibration and as an s-norm cohort. */
  samples: Embedding[];
};

export type SerializedSpeakerProfile = Omit<SpeakerProfile, 'centroid' | 'samples'> & {
  centroid: number[];
  samples: number[][];
};

export type EnrollmentQuality = 'strong' | 'usable' | 'weak';

export type EnrollmentResult = {
  profile: SpeakerProfile;
  quality: EnrollmentQuality;
  /** Human-readable reasons shown on the enrolment screen. */
  notes: string[];
};

/** Keep enrolment memory bounded; the newest samples describe the current mic. */
const maxStoredSamples = 12;

/**
 * Builds a voiceprint from enrolment utterances and calibrates the accept
 * threshold from how tightly those utterances cluster: a consistent speaker in
 * a quiet room gets a strict threshold, a noisy enrolment gets a lenient one
 * (clamped, so a bad enrolment can never open the gate to everyone).
 */
export function enrollProfile(
  id: string,
  label: string,
  samples: readonly Embedding[],
  now: number,
  tuning: SpeakerTuning = defaultTuning.speaker,
): EnrollmentResult {
  if (samples.length === 0) throw new Error('enrolment needs at least one sample');
  const normalized = samples.map(l2Normalize);
  const voiceprint = centroid(normalized);
  const similarities = normalized.map((sample) => cosine(sample, voiceprint));
  const meanSimilarity = mean(similarities);
  const stdSimilarity = stdDev(similarities);

  const calibrated = meanSimilarity - tuning.calibrationSigma * stdSimilarity;
  const threshold = clamp(calibrated, tuning.minThreshold, tuning.maxThreshold);

  const notes: string[] = [];
  let quality: EnrollmentQuality = 'strong';
  if (normalized.length < tuning.enrollmentSamples) {
    quality = 'weak';
    notes.push(`Only ${normalized.length} of ${tuning.enrollmentSamples} phrases recorded.`);
  }
  if (stdSimilarity > 0.12) {
    quality = quality === 'weak' ? 'weak' : 'usable';
    notes.push('Recordings varied a lot - re-enrol somewhere quieter for tighter matching.');
  }
  if (meanSimilarity < tuning.acceptThreshold) {
    quality = 'weak';
    notes.push('Recordings did not cluster; the voiceprint may accept the wrong speaker.');
  }

  return {
    profile: {
      id,
      label,
      createdAt: now,
      updatedAt: now,
      centroid: voiceprint,
      threshold,
      enrollment: {samples: normalized.length, meanSimilarity, stdSimilarity},
      samples: normalized.slice(-maxStoredSamples),
    },
    quality,
    notes,
  };
}

/**
 * Slowly pulls the voiceprint toward accepted turns so it tracks a cold, a new
 * headset, or a different room. Only clearly-above-threshold turns qualify, so
 * an impostor who squeaks past the gate cannot walk the profile toward itself.
 */
export function adaptProfile(
  profile: SpeakerProfile,
  sample: Embedding,
  score: number,
  now: number,
  tuning: SpeakerTuning = defaultTuning.speaker,
): SpeakerProfile {
  if (score < profile.threshold + tuning.adaptationMargin) return profile;
  const samples = [...profile.samples, l2Normalize(sample)].slice(-maxStoredSamples);
  return {
    ...profile,
    centroid: updateCentroid(profile.centroid, sample, tuning.adaptationWeight),
    samples,
    updatedAt: now,
  };
}

export function serializeProfile(profile: SpeakerProfile): SerializedSpeakerProfile {
  return {
    ...profile,
    centroid: serializeEmbedding(profile.centroid),
    samples: profile.samples.map(serializeEmbedding),
  };
}

export function deserializeProfile(raw: SerializedSpeakerProfile): SpeakerProfile {
  return {
    ...raw,
    centroid: deserializeEmbedding(raw.centroid),
    samples: raw.samples.map(deserializeEmbedding),
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
