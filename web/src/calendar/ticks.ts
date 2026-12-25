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

export function formatTick(timeMs: number, kind: TickKind): string {
  const date = new Date(timeMs);
  if (kind === "hour" || kind === "sixHour") {
    return date.toLocaleTimeString("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
    });
  }
  if (kind === "day") {
    return date.toLocaleDateString("en-GB", {
      weekday: "short",
      day: "numeric",
    });
  }
  if (kind === "week") {
    return date.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  }
  return date.toLocaleDateString("en-GB", { month: "short", year: "2-digit" });
}

export function formatNowClock(nowMs: number): string {
  return new Date(nowMs).toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
  });
}
