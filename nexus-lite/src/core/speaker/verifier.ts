import type {SpeakerTuning} from '../../config/tuning.ts';
import {defaultTuning} from '../../config/tuning.ts';
import type {SpeakerProfile} from './profile.ts';
import {cosine, l2Normalize, mean, minPairwiseCosine, stdDev, type Embedding} from './vector.ts';

export type SpeakerDecision = 'accepted' | 'uncertain' | 'rejected' | 'mixed' | 'unenrolled';

export type SpeakerVerification = {
  decision: SpeakerDecision;
  /** Best raw cosine against a profile centroid. */
  score: number;
  /** Cohort-normalised score; comparable across profiles and mic conditions. */
  normalizedScore: number;
  profileId: string | null;
  profileLabel: string | null;
  /** Threshold the score was judged against. */
  threshold: number;
  /** Lowest cosine between sub-windows; low means two people in one segment. */
  windowCohesion: number;
  reasons: string[];
};

export type VerifyInput = {
  /** Embedding of the whole segment. */
  segment: Embedding;
  /** Per-window embeddings, used to detect two voices inside one segment. */
  windows?: readonly Embedding[];
};

/**
 * Decides whether a captured utterance belongs to an enrolled speaker.
 *
 * Three failure modes matter on a phone sitting on a table:
 *  - somebody else talks (rejected),
 *  - somebody else talks *over* the owner (mixed - reject, do not half-trust),
 *  - the owner talks but sounds different today (uncertain - confirm, do not act).
 */
export class SpeakerVerifier {
  #profiles: SpeakerProfile[] = [];

  constructor(private readonly tuning: SpeakerTuning = defaultTuning.speaker) {}

  setProfiles(profiles: readonly SpeakerProfile[]): void {
    this.#profiles = [...profiles];
  }

  get profiles(): readonly SpeakerProfile[] {
    return this.#profiles;
  }

  verify(input: VerifyInput): SpeakerVerification {
    const windows = input.windows ?? [];
    const cohesion = windows.length >= this.tuning.minWindowsForMixCheck ? minPairwiseCosine(windows.map(l2Normalize)) : 1;

    if (this.#profiles.length === 0) {
      return {
        decision: 'unenrolled',
        score: 0,
        normalizedScore: 0,
        profileId: null,
        profileLabel: null,
        threshold: this.tuning.acceptThreshold,
        windowCohesion: cohesion,
        reasons: ['No voice profile enrolled yet.'],
      };
    }

    const segment = l2Normalize(input.segment);
    let best: {profile: SpeakerProfile; score: number} | null = null;
    for (const profile of this.#profiles) {
      const score = cosine(segment, profile.centroid);
      if (!best || score > best.score) best = {profile, score};
    }
    const {profile, score} = best!;
    const normalizedScore = this.#normalize(score, profile);
    const reasons: string[] = [];

    if (cohesion < this.tuning.mixThreshold) {
      reasons.push(`Two voices detected in one utterance (cohesion ${cohesion.toFixed(2)}).`);
      return {
        decision: 'mixed',
        score,
        normalizedScore,
        profileId: profile.id,
        profileLabel: profile.label,
        threshold: profile.threshold,
        windowCohesion: cohesion,
        reasons,
      };
    }

    let decision: SpeakerDecision;
    if (score >= profile.threshold) {
      decision = 'accepted';
      reasons.push(`Matched ${profile.label} (${score.toFixed(2)} >= ${profile.threshold.toFixed(2)}).`);
    } else if (score >= Math.min(profile.threshold, this.tuning.uncertainThreshold)) {
      decision = 'uncertain';
      reasons.push(`Close to ${profile.label} but below threshold (${score.toFixed(2)} < ${profile.threshold.toFixed(2)}).`);
    } else {
      decision = 'rejected';
      reasons.push(`Voice does not match any profile (best ${score.toFixed(2)}).`);
    }

    return {
      decision,
      score,
      normalizedScore,
      profileId: profile.id,
      profileLabel: profile.label,
      threshold: profile.threshold,
      windowCohesion: cohesion,
      reasons,
    };
  }

  /**
   * Symmetric normalisation against the profile's own enrolment samples. It
   * turns a raw cosine into "how many std-devs from this profile's typical
   * self-similarity", which stays stable when the mic or room changes.
   */
  #normalize(score: number, profile: SpeakerProfile): number {
    const selfScores = profile.samples.map((sample) => cosine(sample, profile.centroid));
    if (selfScores.length < 2) return score;
    const spread = stdDev(selfScores);
    if (spread === 0) return score;
    return (score - mean(selfScores)) / spread;
  }
}
