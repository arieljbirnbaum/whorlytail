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

function dayMonth(parts: LocalParts): string {
  const month = MONTHS[parts.month - 1];
  if (month === undefined) return String(parts.day);
  return `${String(parts.day)} ${month}`;
}

function pad2(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}
