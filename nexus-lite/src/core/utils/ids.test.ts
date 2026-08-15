import {describe, expect, test} from 'vitest';
import {createIdFactory, createSessionIdFactory} from './ids.ts';

describe('id factories', () => {
  test('counts up from the seed', () => {
    const next = createIdFactory('turn');

    expect([next(), next(), next()]).toEqual(['turn-1', 'turn-2', 'turn-3']);
  });

  test('session ids from different launches never collide', () => {
    const firstLaunch = createSessionIdFactory('turn', 1_750_000_000_000);
    const secondLaunch = createSessionIdFactory('turn', 1_750_000_000_001);

    const first = [firstLaunch(), firstLaunch(), firstLaunch()];
    const second = [secondLaunch(), secondLaunch(), secondLaunch()];

    // A node that deduplicates by turn id must never see a reused id.
    expect(new Set([...first, ...second]).size).toBe(6);
  });
});
