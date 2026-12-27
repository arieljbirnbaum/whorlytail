import { DAY_MS, MONTH_MS, WEEK_MS } from "../domain/scale.ts";

export type TickKind =
  | "hour"
  | "sixHour"
  | "day"
  | "week"
  | "month"
  | "quarter";

export function tickKind(scaleMs: number, pixelsPerMs: number): TickKind {
  const targetPx = 56;
  const raw = targetPx / Math.max(pixelsPerMs, 1e-12);
  if (scaleMs <= DAY_MS) {
    if (raw < 3_600_000) {
      return "hour";
    }
    if (raw < 6 * 3_600_000) {
      return "sixHour";
    }
    return "day";
  }
  if (scaleMs <= WEEK_MS) {
    if (raw < DAY_MS) {
      return "day";
    }
    return "week";
  }
  if (scaleMs <= MONTH_MS) {
    if (raw < WEEK_MS) {
      return "week";
    }
    return "month";
  }
  if (raw < MONTH_MS) {
    return "month";
  }
  return "quarter";
}

export function startOfTick(timeMs: number, kind: TickKind): number {
  const date = new Date(timeMs);
  switch (kind) {
    case "hour":
      date.setMinutes(0, 0, 0);
      return date.getTime();
    case "sixHour": {
      date.setMinutes(0, 0, 0);
      const hour = date.getHours();
      date.setHours(hour - (hour % 6));
      return date.getTime();
    }
    case "day":
      date.setHours(0, 0, 0, 0);
      return date.getTime();
    case "week": {
      date.setHours(0, 0, 0, 0);
      const weekday = date.getDay();
      const mondayOffset = weekday === 0 ? 6 : weekday - 1;
      date.setDate(date.getDate() - mondayOffset);
      return date.getTime();
    }
    case "month":
      date.setHours(0, 0, 0, 0);
      date.setDate(1);
      return date.getTime();
    case "quarter": {
      date.setHours(0, 0, 0, 0);
      date.setDate(1);
      const month = date.getMonth();
      date.setMonth(month - (month % 3));
      return date.getTime();
    }
  }
}

export function nextTick(timeMs: number, kind: TickKind): number {
  const date = new Date(timeMs);
  switch (kind) {
    case "hour":
      date.setHours(date.getHours() + 1);
      return date.getTime();
    case "sixHour":
      date.setHours(date.getHours() + 6);
      return date.getTime();
    case "day":
      date.setDate(date.getDate() + 1);
      return date.getTime();
    case "week":
      date.setDate(date.getDate() + 7);
      return date.getTime();
    case "month":
      date.setMonth(date.getMonth() + 1);
      return date.getTime();
    case "quarter":
      date.setMonth(date.getMonth() + 3);
      return date.getTime();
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

/** Labels must fit the tick rail; midnight reads as its date, not `00:00`. */
export function formatTick(timeMs: number, kind: TickKind): string {
  const date = new Date(timeMs);
  switch (kind) {
    case "hour":
    case "sixHour":
      if (date.getHours() !== 0) {
        return `${twoDigits(date.getHours())}:${twoDigits(date.getMinutes())}`;
      }
      return `${String(date.getDate())} ${monthLabel(date)}`;
    case "day":
      return `${String(date.getDate())} ${monthLabel(date)}`;
    case "week":
      return `W${twoDigits(isoWeek(date))}`;
    case "month":
    case "quarter":
      return `${monthLabel(date)} ${twoDigits(date.getFullYear() % 100)}`;
  }
}

export function formatNowClock(nowMs: number): string {
  return new Date(nowMs).toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
  });
}
