import {
  type LocalParts,
  localPartsInZone,
  MS_PER_DAY,
  MS_PER_HOUR,
  resolveInstantMs,
  rhythmKind,
} from "../domain/datetime.ts";
import type { GoalState } from "../domain/goals.ts";
import type { WireTrackRow } from "../domain/tracks.ts";

const MS_PER_MINUTE = 60 * 1000;

const MONTHS: readonly string[] = [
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

const weekdayFormatters = new Map<string, Intl.DateTimeFormat>();

export const UNTITLED_GOAL = "Untitled goal";

export function goalTitleLabel(title: string): string {
  return title.trim().length === 0 ? UNTITLED_GOAL : title;
}

export function goalTitleIsUntitled(title: string): boolean {
  return title.trim().length === 0;
}

export function goalStateLabel(state: GoalState): string {
  if (state === "needsAction") return "Needs action";
  if (state === "inProgress") return "In progress";
  if (state === "completed") return "Completed";
  return "Cancelled";
}

export function trackHeading(input: {
  readonly track: WireTrackRow;
  readonly timeZone: string;
}): string {
  if (input.track.cycles.length === 0) return "No cycles yet";
  let minStartMs: number | null = null;
  let maxEndMs: number | null = null;
  for (const cycle of input.track.cycles) {
    const startMs = resolveInstantMs(cycle.interval.startTime);
    const endMs = resolveInstantMs(cycle.interval.endTime);
    if (startMs === null || endMs === null) continue;
    if (minStartMs === null || startMs < minStartMs) minStartMs = startMs;
    if (maxEndMs === null || endMs > maxEndMs) maxEndMs = endMs;
  }
  if (minStartMs === null || maxEndMs === null) return "Undated cycles";
  return cycleSpanLabel({
    startMs: minStartMs,
    endMs: maxEndMs,
    timeZone: input.timeZone,
  });
}

/** Client-side cycle name from its interval. Schemas do not store a title. */
export function cycleSpanLabel(input: {
  readonly startMs: number | null;
  readonly endMs: number | null;
  readonly timeZone: string;
}): string {
  const startMs = input.startMs;
  const endMs = input.endMs;
  if (startMs === null || endMs === null) return "Cycle";
  const start = localPartsInZone(startMs, input.timeZone);
  const end = localPartsInZone(endMs, input.timeZone);
  if (start === null || end === null) return "Cycle";
  const duration = endMs - startMs;
  if (duration >= 5 * MS_PER_DAY && duration <= 9 * MS_PER_DAY) {
    return `Week of ${dayMonth(start)}`;
  }
  if (duration > 0 && duration <= 36 * MS_PER_HOUR) {
    return dayMonth(start);
  }
  const startText = dayMonth(start);
  const endText = dayMonth(end);
  if (startText === endText) return startText;
  return `${startText} – ${endText}`;
}

export function cyclePlaceLabel(input: {
  readonly tracks: readonly WireTrackRow[];
  readonly cycle: string;
  readonly timeZone: string;
}): string {
  for (const track of input.tracks) {
    for (const cycle of track.cycles) {
      if (cycle.cycle !== input.cycle) continue;
      return cycleSpanLabel({
        startMs: resolveInstantMs(cycle.interval.startTime),
        endMs: resolveInstantMs(cycle.interval.endTime),
        timeZone: input.timeZone,
      });
    }
  }
  return "Cycle";
}

export function formatNowLabel(input: {
  readonly instantMs: number;
  readonly timeZone: string;
}): string {
  const parts = localPartsInZone(input.instantMs, input.timeZone);
  if (parts === null) return "Now";
  return `Now · ${dayMonth(parts)}`;
}

export function formatNowClock(input: {
  readonly instantMs: number;
  readonly timeZone: string;
}): string {
  const parts = localPartsInZone(input.instantMs, input.timeZone);
  if (parts === null) return "Now";
  const hour = String(parts.hour).padStart(2, "0");
  const minute = String(parts.minute).padStart(2, "0");
  return `Now · ${hour}:${minute}`;
}

export function formatTrackScaleLabel(rhythmMs: number): string {
  if (rhythmMs >= 300 * MS_PER_DAY) return "Yearly";
  if (rhythmMs >= 80 * MS_PER_DAY) return "Quarterly";
  if (rhythmMs >= 20 * MS_PER_DAY) return "Monthly";
  const kind = rhythmKind(rhythmMs);
  if (kind === "week") return "Weekly";
  if (kind === "day") return "Daily";
  return "Hourly";
}

export function formatRhythmLabel(input: {
  readonly instantMs: number;
  readonly rhythmMs: number;
  readonly timeZone: string;
}): string {
  const parts = localPartsInZone(input.instantMs, input.timeZone);
  if (parts === null) return "";
  const kind = rhythmKind(input.rhythmMs);
  if (kind === "week") return dayMonth(parts);
  if (kind === "day") {
    const weekday = weekdayShort(input.instantMs, input.timeZone);
    if (weekday === null) return dayMonth(parts);
    return `${weekday} ${dayMonth(parts)}`;
  }
  return `${pad2(parts.hour)}:${pad2(parts.minute)}`;
}

function weekdayShort(instantMs: number, timeZone: string): string | null {
  try {
    const weekday = weekdayFormatter(timeZone).format(new Date(instantMs));
    return weekday.length === 0 ? null : weekday;
  } catch {
    return null;
  }
}

function weekdayFormatter(timeZone: string): Intl.DateTimeFormat {
  const cached = weekdayFormatters.get(timeZone);
  if (cached !== undefined) return cached;
  const created = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    weekday: "short",
  });
  weekdayFormatters.set(timeZone, created);
  return created;
}

const shortInstantFormatters = new Map<string, Intl.DateTimeFormat>();

export function formatShortInstant(ms: number, timeZone: string): string {
  try {
    return shortInstantFormatter(timeZone).format(new Date(ms));
  } catch {
    return new Date(ms).toISOString();
  }
}

function shortInstantFormatter(timeZone: string): Intl.DateTimeFormat {
  const cached = shortInstantFormatters.get(timeZone);
  if (cached !== undefined) return cached;
  const created = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
  shortInstantFormatters.set(timeZone, created);
  return created;
}

export function remainingTimeLabel(input: {
  readonly endMs: number;
  readonly nowMs: number;
}): string {
  const remaining = Math.max(0, input.endMs - input.nowMs);
  const days = Math.floor(remaining / MS_PER_DAY);
  const hours = Math.floor((remaining % MS_PER_DAY) / MS_PER_HOUR);
  if (days > 0 && hours > 0) return `${String(days)}d ${String(hours)}h`;
  if (days > 0) return `${String(days)}d`;
  if (hours > 0) return `${String(hours)}h`;
  const minutes = Math.max(1, Math.ceil(remaining / MS_PER_MINUTE));
  return `${String(minutes)}m`;
}

export function overdueSpanLabel(input: {
  readonly dueMs: number;
  readonly nowMs: number;
}): string {
  const overdue = Math.max(0, input.nowMs - input.dueMs);
  const days = Math.floor(overdue / MS_PER_DAY);
  const hours = Math.floor((overdue % MS_PER_DAY) / MS_PER_HOUR);
  if (days > 0) return `${String(days)}d overdue`;
  if (hours > 0) return `${String(hours)}h overdue`;
  return "overdue";
}

export function dueTetherLabel(input: {
  readonly dueMs: number;
  readonly nowMs: number;
  readonly timeZone: string;
}): string {
  const parts = localPartsInZone(input.dueMs, input.timeZone);
  const due = parts === null ? "Due" : `Due ${dayMonth(parts)}`;
  return `${due} · ${overdueSpanLabel({
    dueMs: input.dueMs,
    nowMs: input.nowMs,
  })}`;
}

export function chronometerTrackLabel(input: {
  readonly startMs: number | null;
  readonly endMs: number | null;
  readonly timeZone: string;
}): string {
  const startMs = input.startMs;
  const endMs = input.endMs;
  if (startMs === null || endMs === null) return "—";
  const start = localPartsInZone(startMs, input.timeZone);
  if (start === null) return "Cycle";
  const duration = endMs - startMs;
  if (duration >= 80 * MS_PER_DAY) {
    const quarter = Math.floor((start.month - 1) / 3) + 1;
    return `Q${String(quarter)}`;
  }
  if (duration >= 25 * MS_PER_DAY) {
    const month = MONTHS[start.month - 1];
    return month === undefined ? String(start.month) : month;
  }
  if (duration >= 5 * MS_PER_DAY && duration <= 9 * MS_PER_DAY) {
    const lastDay = localPartsInZone(endMs - 1, input.timeZone);
    if (lastDay === null) return dayMonth(start);
    if (start.month === lastDay.month) {
      return `${String(start.day)}–${String(lastDay.day)} ${monthShort(start)}`;
    }
    return `${dayMonth(start)} – ${dayMonth(lastDay)}`;
  }
  return cycleSpanLabel({
    startMs,
    endMs,
    timeZone: input.timeZone,
  });
}

export function chronometerMobileTrackLabel(input: {
  readonly startMs: number | null;
  readonly endMs: number | null;
  readonly rhythmMs: number;
  readonly timeZone: string;
}): string {
  const compact = chronometerTrackLabel({
    startMs: input.startMs,
    endMs: input.endMs,
    timeZone: input.timeZone,
  });
  const startMs = input.startMs;
  if (startMs === null) return compact;
  const start = localPartsInZone(startMs, input.timeZone);
  if (start === null) return compact;
  const duration =
    input.endMs === null ? input.rhythmMs : input.endMs - startMs;
  if (duration >= 25 * MS_PER_DAY) return `${compact} ${String(start.year)}`;
  return compact;
}

function monthShort(parts: LocalParts): string {
  const month = MONTHS[parts.month - 1];
  if (month === undefined) return String(parts.month);
  return month;
}

function dayMonth(parts: LocalParts): string {
  const month = MONTHS[parts.month - 1];
  if (month === undefined) return String(parts.day);
  return `${String(parts.day)} ${month}`;
}

function pad2(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}
