import {describe, expect, test} from 'vitest';
import {defaultTuning} from '../../config/tuning.ts';
import {adaptProfile, deserializeProfile, enrollProfile, serializeProfile} from './profile.ts';
import {voice, voiceSamples} from './test-voices.ts';
import {cosine} from './vector.ts';

describe('enrollProfile', () => {
  test('builds a voiceprint and calibrates a threshold from consistency', () => {
    const tight = enrollProfile('owner', 'Owner', voiceSamples(1, 5, 0.05), 1000);
    const loose = enrollProfile('owner', 'Owner', voiceSamples(1, 5, 1.2), 1000);

    // A consistent enrolment earns a stricter gate than a noisy one.
    expect(tight.profile.threshold).toBeGreaterThan(loose.profile.threshold);
    expect(tight.quality).toBe('strong');
  });

  test('clamps the threshold so a bad enrolment cannot open the gate to everyone', () => {
    const {profile} = enrollProfile('owner', 'Owner', voiceSamples(1, 5, 6), 1000);

    expect(profile.threshold).toBeGreaterThanOrEqual(defaultTuning.speaker.minThreshold);
    expect(profile.threshold).toBeLessThanOrEqual(defaultTuning.speaker.maxThreshold);
  });

  test('warns when too few phrases were recorded', () => {
    const result = enrollProfile('owner', 'Owner', voiceSamples(1, 2, 0.05), 1000);

    expect(result.quality).toBe('weak');
    expect(result.notes.join(' ')).toContain('2 of 5');
  });

  test('refuses an empty enrolment', () => {
    expect(() => enrollProfile('owner', 'Owner', [], 1000)).toThrow(/at least one sample/u);
  });
});

describe('adaptProfile', () => {
  test('drifts toward a confident match', () => {
    const {profile} = enrollProfile('owner', 'Owner', voiceSamples(1, 5, 0.08), 1000);
    const sample = voice(1, 0.2, 42);
    const score = cosine(sample, profile.centroid);

    const adapted = adaptProfile(profile, sample, score, 2000);

    expect(adapted).not.toBe(profile);
    expect(cosine(sample, adapted.centroid)).toBeGreaterThan(score);
    expect(adapted.updatedAt).toBe(2000);
  });

  test('ignores a barely-passing match so an impostor cannot walk the profile', () => {
    const {profile} = enrollProfile('owner', 'Owner', voiceSamples(1, 5, 0.08), 1000);
    const borderline = profile.threshold + defaultTuning.speaker.adaptationMargin / 2;

    expect(adaptProfile(profile, voice(9, 0.05, 1), borderline, 2000)).toBe(profile);
  });

  test('keeps the stored sample list bounded', () => {
    let profile = enrollProfile('owner', 'Owner', voiceSamples(1, 5, 0.08), 1000).profile;
    for (let i = 0; i < 30; i++) profile = adaptProfile(profile, voice(1, 0.08, 43), 1, 2000 + i);

    expect(profile.samples.length).toBeLessThanOrEqual(12);
  });
});

describe('profile serialisation', () => {
  test('round-trips through storage', () => {
    const {profile} = enrollProfile('owner', 'Owner', voiceSamples(1, 5, 0.08), 1000);
    const restored = deserializeProfile(JSON.parse(JSON.stringify(serializeProfile(profile))));

    expect(restored.threshold).toBe(profile.threshold);
    expect(cosine(restored.centroid, profile.centroid)).toBeCloseTo(1, 6);
    expect(restored.samples).toHaveLength(profile.samples.length);
  });
});
