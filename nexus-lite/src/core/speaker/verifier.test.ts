import {describe, expect, test} from 'vitest';
import {enrollProfile} from './profile.ts';
import {SpeakerVerifier} from './verifier.ts';
import {voice, voiceSamples} from './test-voices.ts';

function enrolledVerifier(seed = 1) {
  const samples = voiceSamples(seed, 5, 0.08);
  const {profile} = enrollProfile('owner', 'Owner', samples, 1000);
  const verifier = new SpeakerVerifier();
  verifier.setProfiles([profile]);
  return {verifier, profile};
}

describe('SpeakerVerifier', () => {
  test('accepts the enrolled speaker', () => {
    const {verifier} = enrolledVerifier();
    const result = verifier.verify({segment: voice(1, 0.08, 11)});

    expect(result.decision).toBe('accepted');
    expect(result.profileId).toBe('owner');
    expect(result.score).toBeGreaterThan(result.threshold);
  });

  test('rejects a different voice', () => {
    const {verifier} = enrolledVerifier();
    const result = verifier.verify({segment: voice(9, 0.08, 12)});

    expect(result.decision).toBe('rejected');
    expect(result.reasons[0]).toContain('does not match');
  });

  test('flags a segment that contains two voices', () => {
    const {verifier} = enrolledVerifier();
    const result = verifier.verify({
      segment: voice(1, 0.08, 13),
      windows: [voice(1, 0.08, 13), voice(1, 0.08, 13), voice(9, 0.08, 12), voice(9, 0.08, 12)],
    });

    expect(result.decision).toBe('mixed');
    expect(result.windowCohesion).toBeLessThan(0.45);
  });

  test('does not run the overlap check on too few windows', () => {
    const {verifier} = enrolledVerifier();
    const result = verifier.verify({segment: voice(1, 0.08, 13), windows: [voice(1, 0.08, 13), voice(9, 0.08, 12)]});

    expect(result.decision).toBe('accepted');
    expect(result.windowCohesion).toBe(1);
  });

  test('reports unenrolled when no profile exists', () => {
    const verifier = new SpeakerVerifier();
    const result = verifier.verify({segment: voice(1, 0.08, 15)});

    expect(result.decision).toBe('unenrolled');
    expect(result.profileId).toBeNull();
  });

  test('treats a borderline match as uncertain rather than accepted', () => {
    const samples = voiceSamples(1, 5, 0.05);
    const {profile} = enrollProfile('owner', 'Owner', samples, 1000);
    const verifier = new SpeakerVerifier();
    // Force a strict threshold: the profile is tight, so a hoarse day should
    // land between "clearly you" and "clearly not you".
    verifier.setProfiles([{...profile, threshold: 0.95}]);
    const result = verifier.verify({segment: voice(1, 0.55, 14)});

    expect(result.decision).toBe('uncertain');
  });
});
