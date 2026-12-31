import { Temporal } from "temporal-polyfill";
import { match } from "ts-pattern";
import type { TrackScale } from "./scale.ts";
import { type DateTime, instantMs } from "./time.ts";
import type { CycleInterval } from "./types.ts";
import { dateTimeAt, dateZone, HOUR_MS, MINUTE_MS } from "./wallClock.ts";

export type DurationUnit = "minute" | "hour" | "day" | "week" | "month";

export type DurationAnchor = "start" | "end";

export type DurationAmount = {
  readonly count: number;
  readonly unit: DurationUnit;
};

export type DurationReading = {
  readonly kind: "exact" | "custom";
  readonly amount: DurationAmount;
};

export type DurationChip = {
  readonly label: string;
  readonly amount: DurationAmount;
};

export const DURATION_UNITS: readonly DurationUnit[] = [
  "minute",
  "hour",
  "day",
  "week",
  "month",
];

const CALENDAR_UNITS: readonly DurationUnit[] = ["month", "week", "day"];
const MATCH_LIMIT = 400;

export function durationUnitLabel(unit: DurationUnit): string {
  return match(unit)
    .with("minute", () => "Min")
    .with("hour", () => "Hr")
    .with("day", () => "Day")
    .with("week", () => "Wk")
    .with("month", () => "Mo")
    .exhaustive();
}

export function anchorAfterEdit(
  previous: DurationAnchor,
  field: "start" | "end" | "duration",
): DurationAnchor {
  return match(field)
    .with("start", () => "start" as const)
    .with("end", () => "end" as const)
    .with("duration", () => previous)
    .exhaustive();
}

function zonedOf(value: DateTime): Temporal.ZonedDateTime {
  return Temporal.Instant.fromEpochMilliseconds(
    instantMs(value),
  ).toZonedDateTimeISO(dateZone(value));
}

function durationLike(
  amount: DurationAmount,
  sign: 1 | -1,
): Temporal.DurationLike {
  const count = amount.count * sign;
  return match(amount.unit)
    .returnType<Temporal.DurationLike>()
    .with("minute", () => ({ minutes: count }))
    .with("hour", () => ({ hours: count }))
    .with("day", () => ({ days: count }))
    .with("week", () => ({ weeks: count }))
    .with("month", () => ({ months: count }))
    .exhaustive();
}

export function shiftByDuration(
  value: DateTime,
  amount: DurationAmount,
  direction: "forward" | "backward",
): DateTime | null {
  const zone = dateZone(value);
  const sign = direction === "forward" ? 1 : -1;
  try {
    const shifted = zonedOf(value).add(durationLike(amount, sign));
    return dateTimeAt(shifted.epochMilliseconds, zone);
  } catch (error) {
    if (error instanceof RangeError) {
      return null;
    }
    throw error;
  }
}

export function applyDuration(
  interval: CycleInterval,
  amount: DurationAmount,
  anchor: DurationAnchor,
): CycleInterval | null {
  return match(anchor)
    .returnType<CycleInterval | null>()
    .with("start", () => {
      const endTime = shiftByDuration(interval.startTime, amount, "forward");
      return endTime === null
        ? null
        : { startTime: interval.startTime, endTime };
    })
    .with("end", () => {
      const startTime = shiftByDuration(interval.endTime, amount, "backward");
      return startTime === null
        ? null
        : { startTime, endTime: interval.endTime };
    })
    .exhaustive();
}

function calendarCount(
  start: Temporal.ZonedDateTime,
  endMs: number,
  unit: DurationUnit,
): number | null {
  for (let count = 1; count <= MATCH_LIMIT; count += 1) {
    const atMs = start.add(durationLike({ count, unit }, 1)).epochMilliseconds;
    if (atMs === endMs) {
      return count;
    }
    if (atMs > endMs) {
      return null;
    }
  }
  return null;
}

function exactAmount(interval: CycleInterval): DurationAmount | null {
  const start = zonedOf(interval.startTime);
  const endMs = instantMs(interval.endTime);
  if (endMs <= start.epochMilliseconds) {
    return null;
  }
  for (const unit of CALENDAR_UNITS) {
    const count = calendarCount(start, endMs, unit);
    if (count !== null) {
      return { count, unit };
    }
  }
  const elapsed = endMs - start.epochMilliseconds;
  if (elapsed % HOUR_MS === 0) {
    return { count: elapsed / HOUR_MS, unit: "hour" };
  }
  if (elapsed % MINUTE_MS === 0) {
    return { count: elapsed / MINUTE_MS, unit: "minute" };
  }
  return null;
}

export function readDuration(interval: CycleInterval): DurationReading {
  const exact = exactAmount(interval);
  if (exact !== null) {
    return { kind: "exact", amount: exact };
  }
  const minutes = Math.max(
    1,
    Math.round(
      (instantMs(interval.endTime) - instantMs(interval.startTime)) / MINUTE_MS,
    ),
  );
  return { kind: "custom", amount: { count: minutes, unit: "minute" } };
}

export function sameAmount(
  left: DurationAmount,
  right: DurationAmount,
): boolean {
  return left.count === right.count && left.unit === right.unit;
}

export function durationChips(scale: TrackScale): readonly DurationChip[] {
  return match(scale)
    .returnType<readonly DurationChip[]>()
    .with("day", () => [
      { label: "15m", amount: { count: 15, unit: "minute" } },
      { label: "30m", amount: { count: 30, unit: "minute" } },
      { label: "1h", amount: { count: 1, unit: "hour" } },
      { label: "1 day", amount: { count: 1, unit: "day" } },
    ])
    .with("week", () => [
      { label: "1 day", amount: { count: 1, unit: "day" } },
      { label: "3 days", amount: { count: 3, unit: "day" } },
      { label: "1 week", amount: { count: 1, unit: "week" } },
    ])
    .with("month", () => [
      { label: "1 week", amount: { count: 1, unit: "week" } },
      { label: "2 weeks", amount: { count: 2, unit: "week" } },
      { label: "1 month", amount: { count: 1, unit: "month" } },
    ])
    .with("quarter", () => [
      { label: "1 month", amount: { count: 1, unit: "month" } },
      { label: "3 months", amount: { count: 3, unit: "month" } },
    ])
    .with("year", () => [
      { label: "3 months", amount: { count: 3, unit: "month" } },
      { label: "6 months", amount: { count: 6, unit: "month" } },
      { label: "12 months", amount: { count: 12, unit: "month" } },
    ])
    .exhaustive();
}
