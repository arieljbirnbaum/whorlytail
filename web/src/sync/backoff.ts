const FIRST_DELAY_MS = 1_000;
const LONGEST_DELAY_MS = 60_000;
const JITTER_SHARE = 0.25;

/**
 * 1, 2, 4, 8, 16, 32, then 60 seconds. Up to a quarter is taken off at random,
 * so clients that failed together do not all return together.
 */
export function backoffDelayMs(failures: number, random: number): number {
  const delay = Math.min(
    FIRST_DELAY_MS * 2 ** Math.max(failures - 1, 0),
    LONGEST_DELAY_MS,
  );
  return Math.round(delay * (1 - JITTER_SHARE * random));
}
