export type IdFactory = () => string;

/**
 * Ids that stay unique across app restarts. Turn ids reach the node, which
 * deduplicates by them, so a counter that restarts at 1 on every launch would
 * make the node silently ignore the first turns of the new session.
 */
export function createSessionIdFactory(prefix: string, startedAt: number): IdFactory {
  return createIdFactory(`${prefix}-${startedAt.toString(36)}`);
}

/**
 * Ids that only need to be unique within one run, such as protocol frame ids.
 * `seed` keeps tests deterministic.
 */
export function createIdFactory(prefix: string, seed = 0): IdFactory {
  let counter = seed;
  return () => {
    counter += 1;
    return `${prefix}-${counter.toString(36)}`;
  };
}
