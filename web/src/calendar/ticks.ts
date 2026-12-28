import { DAY_MS, MONTH_MS, QUARTER_MS, WEEK_MS } from "../domain/scale.ts";
import { MIN_TICK_SPACING_PX } from "./rail.ts";

export type LabelKind =
  | "hour"
  | "sixHour"
  | "day"
  | "week"
  | "month"
  | "quarter"
  | "year";

export type TickKind = LabelKind | "twelveHour" | "halfMonth";

export type LabeledTick = {
  readonly tier: "major" | "standard";
  readonly time: number;
  readonly label: string;
};

export type Tick =
  | LabeledTick
  | { readonly tier: "minor"; readonly time: number };

const LABEL_KINDS: readonly LabelKind[] = [
  "sixHour",
  "day",
  "week",
  "month",
  "quarter",
  "year",
];

const HOUR_MS = 3_600_000;

/** Shortest real length of each step; a clock change can cost an hour. */
const SHORTEST_STEP_MS: Readonly<Record<TickKind, number>> = {
  hour: HOUR_MS,
  sixHour: 5 * HOUR_MS,
  twelveHour: 11 * HOUR_MS,
  day: DAY_MS - HOUR_MS,
  week: WEEK_MS - HOUR_MS,
  halfMonth: 13 * DAY_MS - HOUR_MS,
  month: 28 * DAY_MS - HOUR_MS,
  quarter: 90 * DAY_MS - HOUR_MS,
  year: 365 * DAY_MS,
};

const COARSER_LABEL: Readonly<Record<LabelKind, LabelKind | null>> = {
  hour: "sixHour",
  sixHour: "day",
  day: "week",
  week: "month",
  month: "quarter",
  quarter: "year",
  year: null,
};

/** Months skip weeks, whose boundaries would miss the 1st. */
const FINER_LABEL: Readonly<Record<LabelKind, LabelKind | null>> = {
  hour: null,
  sixHour: "hour",
  day: "sixHour",
  week: "day",
  month: "day",
  quarter: "month",
  year: "quarter",
};

/** Unlabeled steps inside each labeled one, finest first. */
const MINOR_STEPS: Readonly<Record<LabelKind, readonly TickKind[]>> = {
  hour: [],
  sixHour: ["hour"],
  day: ["sixHour", "twelveHour"],
  week: ["day"],
  month: ["week", "halfMonth"],
  quarter: ["month"],
  year: ["quarter"],
};

const HOUR_LABEL_SPACING_PX = 2 * MIN_TICK_SPACING_PX;
const FINER_LABEL_SPACING_PX = 1.25 * MIN_TICK_SPACING_PX;
export const MIN_MINOR_SPACING_PX = 8;

function ownKind(scaleMs: number): LabelKind {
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

/**
 * Hours still label every midnight, so they take over once they have room.
 * Other finer units hide the coarser boundary among their own, so they wait
 * until the view holds fewer than two of the coarser unit.
 */
function takesOver(
  finer: LabelKind,
  current: LabelKind,
  pixelsPerMs: number,
  visibleMs: number,
): boolean {
  const spacing = SHORTEST_STEP_MS[finer] * pixelsPerMs;
  if (finer === "hour" || finer === "sixHour") {
    return spacing >= HOUR_LABEL_SPACING_PX;
  }
  return (
    spacing >= FINER_LABEL_SPACING_PX &&
    visibleMs < 2 * SHORTEST_STEP_MS[current]
  );
}

function labelKind(
  scaleMs: number,
  pixelsPerMs: number,
  visibleMs: number,
): LabelKind {
  let kind = ownKind(scaleMs);
  let coarser = COARSER_LABEL[kind];
  while (
    coarser !== null &&
    SHORTEST_STEP_MS[kind] * pixelsPerMs < MIN_TICK_SPACING_PX
  ) {
    kind = coarser;
    coarser = COARSER_LABEL[kind];
  }
  let finer = FINER_LABEL[kind];
  while (finer !== null && takesOver(finer, kind, pixelsPerMs, visibleMs)) {
    kind = finer;
    finer = FINER_LABEL[kind];
  }
  return kind;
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
 * A graduated ruler: one labeled unit per track, raised to `major` on its
 * parent's boundaries, with unlabeled minor steps wherever those have room.
 */
export function calendarTicks(
  startMs: number,
  endMs: number,
  scaleMs: number,
  pixelsPerMs: number,
): readonly Tick[] {
  const labeled = labelKind(scaleMs, pixelsPerMs, endMs - startMs);
  const ticks: Tick[] = boundariesBetween(startMs, endMs, labeled).map((time) =>
    labeledTick(time, labeled),
  );
  const minor = MINOR_STEPS[labeled].find(
    (kind) => SHORTEST_STEP_MS[kind] * pixelsPerMs >= MIN_MINOR_SPACING_PX,
  );
  if (minor === undefined) {
    return ticks;
  }
  for (const time of boundariesBetween(startMs, endMs, minor)) {
    const before = startOfTick(time, labeled);
    const after = nextTick(before, labeled);
    const room = Math.min(time - before, after - time) * pixelsPerMs;
    if (room >= MIN_MINOR_SPACING_PX) {
      ticks.push({ tier: "minor", time });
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
      // Subtracting keeps the second 02:00 apart when the clocks go back.
      return (
        timeMs -
        date.getMinutes() * 60_000 -
        date.getSeconds() * 1_000 -
        date.getMilliseconds()
      );
    case "sixHour":
      return new Date(year, month, day, hour - (hour % 6)).getTime();
    case "twelveHour":
      return new Date(year, month, day, hour - (hour % 12)).getTime();
    case "day":
      return new Date(year, month, day).getTime();
    case "week":
      return new Date(year, month, day - ((date.getDay() + 6) % 7)).getTime();
    case "halfMonth":
      return new Date(year, month, day < 16 ? 1 : 16).getTime();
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
      return startOfTick(timeMs + HOUR_MS, "hour");
    case "sixHour":
      return new Date(year, month, day, hour - (hour % 6) + 6).getTime();
    case "twelveHour":
      return new Date(year, month, day, hour - (hour % 12) + 12).getTime();
    case "day":
      return new Date(year, month, day + 1).getTime();
    case "week":
      return new Date(year, month, day + 7).getTime();
    case "halfMonth":
      return day < 16
        ? new Date(year, month, 16).getTime()
        : new Date(year, month + 1, 1).getTime();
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
function isoWeek(date: Date): {
  readonly week: number;
  readonly weekYear: number;
} {
  const weekday = (date.getDay() + 6) % 7;
  const thursday = Date.UTC(
    date.getFullYear(),
    date.getMonth(),
    date.getDate() - weekday + 3,
  );
  const weekYear = new Date(thursday).getUTCFullYear();
  const yearStart = Date.UTC(weekYear, 0, 1);
  return {
    week: 1 + Math.floor((thursday - yearStart) / WEEK_MS),
    weekYear,
  };
}

function dayLabel(date: Date): string {
  return `${String(date.getDate())} ${monthLabel(date)}`;
}

function clockLabel(date: Date): string {
  return `${twoDigits(date.getHours())}:${twoDigits(date.getMinutes())}`;
}

function quarterLabel(date: Date): string {
  return `Q${String(Math.floor(date.getMonth() / 3) + 1)}`;
}

function startsParent(timeMs: number, parent: LabelKind): boolean {
  return startOfTick(timeMs, parent) === timeMs;
}

/** Names only the local unit, plus its parent on the parent's boundary. */
export function labeledTick(timeMs: number, kind: LabelKind): LabeledTick {
  const date = new Date(timeMs);
  const year = String(date.getFullYear());
  const major = (label: string): LabeledTick => ({
    tier: "major",
    time: timeMs,
    label,
  });
  const standard = (label: string): LabeledTick => ({
    tier: "standard",
    time: timeMs,
    label,
  });
  switch (kind) {
    case "hour":
    case "sixHour":
      return startsParent(timeMs, "day")
        ? major(dayLabel(date))
        : standard(clockLabel(date));
    case "day":
      return startsParent(timeMs, "month")
        ? major(dayLabel(date))
        : standard(String(date.getDate()));
    case "week": {
      const { week, weekYear } = isoWeek(date);
      const label = `W${twoDigits(week)}`;
      return week === 1
        ? major(`${label} ${String(weekYear)}`)
        : standard(label);
    }
    case "month":
      return startsParent(timeMs, "year")
        ? major(`${monthLabel(date)} ${year}`)
        : standard(monthLabel(date));
    case "quarter":
      return startsParent(timeMs, "year")
        ? major(`${quarterLabel(date)} ${year}`)
        : standard(quarterLabel(date));
    case "year":
      return standard(year);
  }
}

export type LabelShape = {
  readonly tier: "major" | "standard";
  readonly label: string;
};

/** One of each label the ruler can show, with every digit as `0`. */
export function labelShapes(): readonly LabelShape[] {
  const start = new Date(2026, 0, 1).getTime();
  const end = new Date(2026, 11, 31).getTime();
  const shapes = new Map<string, LabelShape>();
  for (const kind of LABEL_KINDS) {
    for (const time of boundariesBetween(start, end, kind)) {
      const tick = labeledTick(time, kind);
      const label = tick.label.replace(/\d/g, "0");
      shapes.set(`${tick.tier} ${label}`, { tier: tick.tier, label });
    }
  }
  return [...shapes.values()];
}

const CLOCK_PIXELS_PER_DAY = 120;

export function formatNowClock(nowMs: number): string {
  return `Now · ${clockLabel(new Date(nowMs))}`;
}

export function formatViewedClock(viewedMs: number, nowMs: number): string {
  return formatViewed(viewedMs, nowMs, CLOCK_PIXELS_PER_DAY);
}

/** Says only as much as the track under the pill can resolve. */
function formatInstant(timeMs: number, pixelsPerDay: number): string {
  const date = new Date(timeMs);
  const year = String(date.getFullYear());
  if (pixelsPerDay >= CLOCK_PIXELS_PER_DAY) {
    return clockLabel(date);
  }
  if (pixelsPerDay >= 20) {
    return dayLabel(date);
  }
  if (pixelsPerDay >= 5) {
    return `${monthLabel(date)} ${year}`;
  }
  if (pixelsPerDay >= 0.5) {
    return `${quarterLabel(date)} ${year}`;
  }
  return year;
}

export function formatNow(nowMs: number, pixelsPerDay: number): string {
  return `Now · ${formatInstant(nowMs, pixelsPerDay)}`;
}

/** A clock time on another day than `Now` would be ambiguous without its date. */
export function formatViewed(
  viewedMs: number,
  nowMs: number,
  pixelsPerDay: number,
): string {
  const instant = formatInstant(viewedMs, pixelsPerDay);
  const sameDay = startOfTick(viewedMs, "day") === startOfTick(nowMs, "day");
  return pixelsPerDay >= CLOCK_PIXELS_PER_DAY && !sameDay
    ? `${dayLabel(new Date(viewedMs))} ${instant}`
    : instant;
}
