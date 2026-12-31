import { Temporal } from "temporal-polyfill";
import { resolveZone } from "./time.ts";
import type {
  BacklogCommand,
  BacklogStep,
  CycleInterval,
  DateTime,
} from "./types.ts";

export const STARTER_PLAN_NAME = "My Plan";

type Period = {
  readonly start: Temporal.PlainDate;
  readonly length: Temporal.DurationLike;
};

/** Coarse to fine: the year, month, week and day that hold `nowMs`. */
function currentPeriods(nowMs: number, timeZone: string): readonly Period[] {
  const today = Temporal.Instant.fromEpochMilliseconds(nowMs)
    .toZonedDateTimeISO(resolveZone(timeZone))
    .toPlainDate();
  return [
    { start: today.with({ month: 1, day: 1 }), length: { years: 1 } },
    { start: today.with({ day: 1 }), length: { months: 1 } },
    {
      start: today.subtract({ days: today.dayOfWeek - 1 }),
      length: { weeks: 1 },
    },
    { start: today, length: { days: 1 } },
  ];
}

function intervalOf(
  { start, length }: Period,
  timeZone: string,
): CycleInterval {
  const midnight = (date: Temporal.PlainDate): DateTime => ({
    wall: { local: `${date.toString()}T00:00:00`, timeZone },
  });
  return {
    startTime: midnight(start),
    endTime: midnight(start.add(length)),
  };
}

export function planUri(
  username: string,
  serverName: string,
  id: string,
): string {
  const encoded = encodeURIComponent(username).replace(
    /[!'()*]/g,
    (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `whorlytail://${encoded}@${serverName}/plan/${id}`;
}

/** The server that a plan's URI names. */
export function serverNameOf(plan: string): string | null {
  return /^whorlytail:\/\/[^@/]+@([^/]+)\/plan\/[^/]+$/.exec(plan)?.[1] ?? null;
}

/** A track per period, each with its current cycle, in one all-or-nothing edit. */
export function starterTracks(
  plan: string,
  timeZone: string,
  nowMs: number,
  newId: () => string,
): BacklogCommand {
  return {
    command: "bulk",
    commands: currentPeriods(nowMs, timeZone).flatMap(
      (period, index): readonly BacklogStep[] => {
        const track = `${plan}/track/${newId()}`;
        return [
          { command: "addTrack", track, index },
          {
            command: "addCycle",
            cycle: `${plan}/cycle/${newId()}`,
            track,
            interval: intervalOf(period, timeZone),
          },
        ];
      },
    ),
  };
}
