import type { CycleInterval } from "../domain/tracks.ts";

/** Rough week around now so the calendar has a current cycle to paint. */
export function defaultCycleInterval(
  timeZone: string,
  nowMs = Date.now(),
): CycleInterval {
  const day = 24 * 60 * 60 * 1000;
  return {
    startTime: {
      fixed: {
        instant: new Date(nowMs - 3 * day).toISOString(),
        timeZone,
      },
    },
    endTime: {
      fixed: {
        instant: new Date(nowMs + 4 * day).toISOString(),
        timeZone,
      },
    },
  };
}
