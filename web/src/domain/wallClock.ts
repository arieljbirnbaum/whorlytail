import { Temporal } from "temporal-polyfill";
import { match } from "ts-pattern";
import type { TrackScale } from "./scale.ts";
import {
  type DateTime,
  fixedDateTime,
  instantMs,
  isKnownTimeZone,
  resolveZone,
  wallDateTime,
  zoneOf,
} from "./time.ts";

export const MINUTE_MS = 60_000;
export const HOUR_MS = 60 * MINUTE_MS;

export type WallClock = {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly hour: number;
  readonly minute: number;
};

export type ClockInstance = {
  readonly instantMs: number;
  readonly offset: string;
  readonly zoneName: string;
  readonly shown: WallClock;
};

export type ClockReading =
  | { readonly kind: "single"; readonly instance: ClockInstance }
  | {
      readonly kind: "repeated" | "skipped";
      readonly earlier: ClockInstance;
      readonly later: ClockInstance;
    };

export function browserZone(): string {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return isKnownTimeZone(zone) ? zone : "UTC";
}

export function editingZone(preferred: string): string {
  return isKnownTimeZone(preferred) ? preferred : browserZone();
}

export function dateZone(value: DateTime): string {
  return editingZone(zoneOf(value));
}

function plainOf(clock: WallClock): Temporal.PlainDateTime {
  return Temporal.PlainDateTime.from(clock);
}

function clockOf(value: Temporal.PlainDateTime): WallClock {
  return {
    year: value.year,
    month: value.month,
    day: value.day,
    hour: value.hour,
    minute: value.minute,
  };
}

function zoned(atMs: number, timeZone: string): Temporal.ZonedDateTime {
  return Temporal.Instant.fromEpochMilliseconds(atMs).toZonedDateTimeISO(
    resolveZone(timeZone),
  );
}

export function wallClockAt(atMs: number, timeZone: string): WallClock {
  return clockOf(zoned(atMs, timeZone).toPlainDateTime());
}

export function wallClockOf(value: DateTime): WallClock {
  return wallClockAt(instantMs(value), dateZone(value));
}

export function offsetLabel(offsetNanoseconds: number): string {
  const minutes = Math.round(Math.abs(offsetNanoseconds) / 60e9);
  const sign = offsetNanoseconds < 0 ? "−" : "+";
  const rest = minutes % 60;
  return `${sign}${String(Math.floor(minutes / 60))}${rest === 0 ? "" : `:${String(rest).padStart(2, "0")}`}`;
}

export function zoneNameAt(atMs: number, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: resolveZone(timeZone),
    timeZoneName: "short",
  }).formatToParts(atMs);
  return parts.find((part) => part.type === "timeZoneName")?.value ?? timeZone;
}

function instanceOf(value: Temporal.ZonedDateTime, timeZone: string) {
  return {
    instantMs: value.epochMilliseconds,
    offset: offsetLabel(value.offsetNanoseconds),
    zoneName: zoneNameAt(value.epochMilliseconds, timeZone),
    shown: clockOf(value.toPlainDateTime()),
  };
}

export function readClock(clock: WallClock, timeZone: string): ClockReading {
  const zone = resolveZone(timeZone);
  const plain = plainOf(clock);
  const earlier = plain.toZonedDateTime(zone, { disambiguation: "earlier" });
  const later = plain.toZonedDateTime(zone, { disambiguation: "later" });
  if (earlier.epochMilliseconds === later.epochMilliseconds) {
    return { kind: "single", instance: instanceOf(earlier, zone) };
  }
  const isRepeated = earlier.toPlainDateTime().equals(plain);
  return {
    kind: isRepeated ? "repeated" : "skipped",
    earlier: instanceOf(earlier, zone),
    later: instanceOf(later, zone),
  };
}

function localText(clock: WallClock): string {
  return plainOf(clock).toString({ smallestUnit: "second" });
}

/** An unambiguous time stays a wall time; a chosen instance is fixed. */
export function dateTimeOf(
  clock: WallClock,
  timeZone: string,
  choice: "earlier" | "later" | null,
): DateTime {
  const reading = readClock(clock, timeZone);
  if (reading.kind === "single") {
    return wallDateTime(localText(clock), timeZone);
  }
  const fallback = reading.kind === "repeated" ? "earlier" : "later";
  const instance = reading[choice ?? fallback];
  return fixedDateTime(instance.instantMs, timeZone);
}

export function dateTimeAt(atMs: number, timeZone: string): DateTime {
  const clock = wallClockAt(atMs, timeZone);
  const reading = readClock(clock, timeZone);
  return reading.kind === "single" && reading.instance.instantMs === atMs
    ? wallDateTime(localText(clock), timeZone)
    : fixedDateTime(atMs, timeZone);
}

export function sameClock(left: WallClock, right: WallClock): boolean {
  return plainOf(left).equals(plainOf(right));
}

export function sameDay(left: WallClock, right: WallClock): boolean {
  return (
    left.year === right.year &&
    left.month === right.month &&
    left.day === right.day
  );
}

export function shiftClock(
  clock: WallClock,
  by: Temporal.DurationLike,
): WallClock {
  return clockOf(plainOf(clock).add(by));
}

export function clockText(clock: WallClock): string {
  return `${String(clock.hour).padStart(2, "0")}:${String(clock.minute).padStart(2, "0")}`;
}

export function dateText(clock: WallClock, format: Intl.DateTimeFormatOptions) {
  return plainOf(clock).toLocaleString("en-GB", format);
}

export function dateTimeText(value: DateTime): string {
  const atMs = instantMs(value);
  const zone = dateZone(value);
  const clock = wallClockAt(atMs, zone);
  const day = dateText(clock, {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
  return `${day} · ${clockText(clock)} ${zoneNameAt(atMs, zone)}`;
}

export function shortDateTimeText(value: DateTime): string {
  const clock = wallClockOf(value);
  const day = dateText(clock, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
  return `${day}, ${clockText(clock)}`;
}

export function monthDays(year: number, month: number): readonly WallClock[] {
  const first = Temporal.PlainDate.from({ year, month, day: 1 });
  const start = first.subtract({ days: first.dayOfWeek - 1 });
  const weeks = Math.ceil((first.dayOfWeek - 1 + first.daysInMonth) / 7);
  return Array.from({ length: weeks * 7 }, (_, index) =>
    clockOf(start.add({ days: index }).toPlainDateTime()),
  );
}

export function scaleLength(scale: TrackScale): Temporal.DurationLike {
  return match(scale)
    .returnType<Temporal.DurationLike>()
    .with("day", () => ({ days: 1 }))
    .with("week", () => ({ weeks: 1 }))
    .with("month", () => ({ months: 1 }))
    .with("quarter", () => ({ months: 3 }))
    .with("year", () => ({ years: 1 }))
    .exhaustive();
}

export function periodStart(clock: WallClock, scale: TrackScale): WallClock {
  const date = plainOf(clock).toPlainDate();
  const start = match(scale)
    .with("day", () => date)
    .with("week", () => date.subtract({ days: date.dayOfWeek - 1 }))
    .with("month", () => date.with({ day: 1 }))
    .with("quarter", () =>
      date.with({ month: Math.floor((date.month - 1) / 3) * 3 + 1, day: 1 }),
    )
    .with("year", () => date.with({ month: 1, day: 1 }))
    .exhaustive();
  return clockOf(start.toPlainDateTime());
}

export type ClockShortcut = {
  readonly label: string;
  readonly clock: WallClock;
};

export function clockShortcuts(
  now: WallClock,
  scale: TrackScale,
): readonly ClockShortcut[] {
  const nextHour = shiftClock({ ...now, minute: 0 }, { hours: 1 });
  const today = periodStart(now, "day");
  const tomorrow = shiftClock(today, { days: 1 });
  const nextPeriod = shiftClock(periodStart(now, scale), scaleLength(scale));
  return match(scale)
    .returnType<readonly ClockShortcut[]>()
    .with("day", () => [
      { label: "Next hour", clock: nextHour },
      { label: "18:00", clock: { ...today, hour: 18 } },
      { label: "Tomorrow", clock: tomorrow },
    ])
    .with("week", () => [
      { label: "Today", clock: today },
      { label: "Tomorrow", clock: tomorrow },
      { label: "Next week", clock: nextPeriod },
    ])
    .with("month", () => [
      { label: "This month", clock: periodStart(now, "month") },
      { label: "Next month", clock: nextPeriod },
    ])
    .with("quarter", () => [
      { label: "This quarter", clock: periodStart(now, "quarter") },
      { label: "Next quarter", clock: nextPeriod },
    ])
    .with("year", () => [
      { label: "This year", clock: periodStart(now, "year") },
      { label: "Next year", clock: nextPeriod },
    ])
    .exhaustive();
}
