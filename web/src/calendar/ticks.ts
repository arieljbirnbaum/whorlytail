import { DAY_MS, MONTH_MS, QUARTER_MS, WEEK_MS } from "../domain/scale.ts";
import { MIN_TICK_SPACING_PX } from "./rail.ts";

export type TickKind =
  | "hour"
  | "sixHour"
  | "day"
  | "week"
  | "month"
  | "quarter"
  | "year";

export type Tick = { readonly time: number; readonly label: string };

type TickStep = { readonly kind: TickKind; readonly duration: number };

const HOUR_MS = 3_600_000;
const YEAR_MS = 365 * DAY_MS;

/** Finer ticks are optional, so they wait until they have room to spare. */
const MINOR_TICK_SPACING_PX = 2.5 * MIN_TICK_SPACING_PX;

/** Shortest real length of each boundary step; clock changes cost an hour. */
const MAJOR_STEPS: readonly TickStep[] = [
  { kind: "day", duration: DAY_MS - HOUR_MS },
  { kind: "week", duration: WEEK_MS - HOUR_MS },
  { kind: "month", duration: 28 * DAY_MS - HOUR_MS },
  { kind: "quarter", duration: 90 * DAY_MS - HOUR_MS },
  { kind: "year", duration: YEAR_MS },
];

function nominalKind(scaleMs: number): TickKind {
  if (scaleMs <= DAY_MS) {
    return "day";
  }
  if (scaleMs <= WEEK_MS) {
    return "week";
  }
  if (scaleMs <= MONTH_MS) {
    return "month";
  }
  if (scaleMs <= QUARTER_MS) {
    return "quarter";
  }
  return "year";
}

/** The track's own boundary, or the next coarser one with room for its pill. */
function majorKind(scaleMs: number, pixelsPerMs: number): TickKind {
  const nominal = nominalKind(scaleMs);
  const from = MAJOR_STEPS.findIndex((step) => step.kind === nominal);
  for (const step of MAJOR_STEPS.slice(from)) {
    if (step.duration * pixelsPerMs >= MIN_TICK_SPACING_PX) {
      return step.kind;
    }
  }
  return "year";
}

function minorSteps(major: TickKind): readonly TickStep[] {
  switch (major) {
    case "day":
      return [
        { kind: "hour", duration: HOUR_MS },
        { kind: "sixHour", duration: 6 * HOUR_MS },
      ];
    case "week":
      return [{ kind: "day", duration: DAY_MS }];
    case "month":
      return [{ kind: "week", duration: WEEK_MS }];
    case "quarter":
      return [{ kind: "month", duration: MONTH_MS }];
    case "year":
      return [{ kind: "quarter", duration: QUARTER_MS }];
    case "hour":
    case "sixHour":
      return [];
  }
}

function boundariesBetween(
  startMs: number,
  endMs: number,
  kind: TickKind,
): number[] {
  const times: number[] = [];
  let time = startOfTick(startMs, kind);
  while (time <= endMs) {
    times.push(time);
    const following = nextTick(time, kind);
    if (following <= time) {
      break;
    }
    time = following;
  }
  return times;
}

/**
 * Every boundary of the track's own calendar unit, plus finer ticks where they
 * fit. A finer tick that would crowd a boundary (or repeat it) is dropped.
 */
export function calendarTicks(
  startMs: number,
  endMs: number,
  scaleMs: number,
  pixelsPerMs: number,
): readonly Tick[] {
  const major = majorKind(scaleMs, pixelsPerMs);
  const ticks = boundariesBetween(startMs, endMs, major).map((time) => ({
    time,
    label: formatTick(time, major),
  }));
  const minor = minorSteps(major).find(
    (step) => step.duration * pixelsPerMs >= MINOR_TICK_SPACING_PX,
  );
  if (minor === undefined) {
    return ticks;
  }
  for (const time of boundariesBetween(startMs, endMs, minor.kind)) {
    const before = startOfTick(time, major);
    const after = nextTick(before, major);
    const room = Math.min(time - before, after - time) * pixelsPerMs;
    if (room >= MIN_TICK_SPACING_PX) {
      ticks.push({ time, label: formatTick(time, minor.kind) });
    }
  }
  return ticks.sort((left, right) => left.time - right.time);
}

/** Boundaries are local wall-clock instants, so they follow clock changes. */
export function startOfTick(timeMs: number, kind: TickKind): number {
  const date = new Date(timeMs);
  const year = date.getFullYear();
  const month = date.getMonth();
  const day = date.getDate();
  const hour = date.getHours();
  switch (kind) {
    case "hour":
      return date.setMinutes(0, 0, 0);
    case "sixHour":
      return new Date(year, month, day, hour - (hour % 6)).getTime();
    case "day":
      return new Date(year, month, day).getTime();
    case "week":
      return new Date(year, month, day - ((date.getDay() + 6) % 7)).getTime();
    case "month":
      return new Date(year, month, 1).getTime();
    case "quarter":
      return new Date(year, month - (month % 3), 1).getTime();
    case "year":
      return new Date(year, 0, 1).getTime();
  }
}

export function nextTick(timeMs: number, kind: TickKind): number {
  const date = new Date(timeMs);
  const year = date.getFullYear();
  const month = date.getMonth();
  const day = date.getDate();
  const hour = date.getHours();
  switch (kind) {
    case "hour":
      return new Date(year, month, day, hour + 1).getTime();
    case "sixHour":
      return new Date(year, month, day, hour + 6).getTime();
    case "day":
      return new Date(year, month, day + 1).getTime();
    case "week":
      return new Date(year, month, day + 7).getTime();
    case "month":
      return new Date(year, month + 1, 1).getTime();
    case "quarter":
      return new Date(year, month + 3, 1).getTime();
    case "year":
      return new Date(year + 1, 0, 1).getTime();
  }
}

const MONTH_LABELS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

function monthLabel(date: Date): string {
  const label = MONTH_LABELS[date.getMonth()];
  if (label === undefined) {
    throw new Error("Invalid tick date");
  }
  return label;
}

function twoDigits(value: number): string {
  return String(value).padStart(2, "0");
}

/** ISO 8601: a week belongs to the year that holds its Thursday. */
function isoWeek(date: Date): number {
  const weekday = (date.getDay() + 6) % 7;
  const thursday = Date.UTC(
    date.getFullYear(),
    date.getMonth(),
    date.getDate() - weekday + 3,
  );
  const yearStart = Date.UTC(new Date(thursday).getUTCFullYear(), 0, 1);
  return 1 + Math.floor((thursday - yearStart) / WEEK_MS);
}

function dayLabel(date: Date): string {
  return `${String(date.getDate())} ${monthLabel(date)}`;
}

function clockLabel(date: Date): string {
  return `${twoDigits(date.getHours())}:${twoDigits(date.getMinutes())}`;
}

/** Midnight reads as its date, not `00:00`. */
export function formatTick(timeMs: number, kind: TickKind): string {
  const date = new Date(timeMs);
  switch (kind) {
    case "hour":
    case "sixHour":
      return date.getHours() === 0 ? dayLabel(date) : clockLabel(date);
    case "day":
      return dayLabel(date);
    case "week":
      return `W${twoDigits(isoWeek(date))}`;
    case "month":
    case "quarter":
      return monthLabel(date);
    case "year":
      return String(date.getFullYear());
  }
}

/** Says only as much as the track under the pill can resolve. */
export function formatNow(nowMs: number, pixelsPerDay: number): string {
  const date = new Date(nowMs);
  const year = String(date.getFullYear());
  if (pixelsPerDay >= 120) {
    return `Now · ${clockLabel(date)}`;
  }
  if (pixelsPerDay >= 20) {
    return `Now · ${dayLabel(date)}`;
  }
  if (pixelsPerDay >= 5) {
    return `Now · ${monthLabel(date)} ${year}`;
  }
  if (pixelsPerDay >= 0.5) {
    const quarter = Math.floor(date.getMonth() / 3) + 1;
    return `Now · Q${String(quarter)} ${year}`;
  }
  return `Now · ${year}`;
}
