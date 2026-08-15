import {describe, expect, test} from 'vitest';
import {matchWakeWord} from './wake-word.ts';

describe('matchWakeWord', () => {
  test('matches the exact phrase and returns the remainder', () => {
    const match = matchWakeWord('Hey Nexus, open my inbox', 'hey nexus');

    expect(match.matched).toBe(true);
    expect(match.index).toBe(0);
    expect(match.remainder).toBe('open my inbox');
  });

  test('tolerates the mangling a small on-device recogniser produces', () => {
    expect(matchWakeWord('hey neksus what is the time', 'hey nexus').matched).toBe(true);
    expect(matchWakeWord('hai nexus tolong buka email', 'hai nexus').matched).toBe(true);
  });

  test('matches a phrase spoken after a short lead-in', () => {
    const match = matchWakeWord('um ok hey nexus remind me later', 'hey nexus');

    expect(match.matched).toBe(true);
    expect(match.index).toBe(2);
    expect(match.remainder).toBe('um ok remind me later');
  });

  test('ignores the phrase deep inside a sentence', () => {
    // Someone talking *about* the assistant is not talking *to* it.
    const match = matchWakeWord('I told Sarah that I always say hey nexus to my laptop', 'hey nexus');

    expect(match.matched).toBe(false);
  });

  test('rejects unrelated speech', () => {
    const match = matchWakeWord('can you pass me the salt', 'hey nexus');

    expect(match.matched).toBe(false);
    expect(match.confidence).toBeLessThan(0.78);
    expect(match.remainder).toBe('can you pass me the salt');
  });

  test('handles empty input', () => {
    expect(matchWakeWord('', 'hey nexus').matched).toBe(false);
    expect(matchWakeWord('hey nexus', '').matched).toBe(false);
  });
});
