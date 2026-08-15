export type IdFactory = () => string;

/**
 * Ids only need to be unique within one app run and one node session, so a
 * counter beats pulling in a uuid dependency. `seed` keeps tests deterministic.
 */
export function createIdFactory(prefix: string, seed = 0): IdFactory {
  let counter = seed;
  return () => {
    counter += 1;
    return `${prefix}-${counter.toString(36)}`;
  };
}
