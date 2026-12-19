import {
  type LocalParts,
  localPartsInZone,
  resolveInstantMs,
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

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const WEEK_MS = 7 * DAY_MS;

export const UNTITLED_GOAL = "Untitled goal";

export function goalTitleLabel(title: string): string {
  return title.trim().length === 0 ? UNTITLED_GOAL : title;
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
  const ranked: { readonly startMs: number; readonly span: string }[] = [];
  for (const cycle of input.track.cycles) {
    const startMs = resolveInstantMs(cycle.interval.startTime);
    const endMs = resolveInstantMs(cycle.interval.endTime);
    ranked.push({
      startMs: startMs ?? 0,
      span: cycleSpanLabel({
        startMs,
        endMs,
        timeZone: input.timeZone,
      }),
    });
  }
  ranked.sort((left, right) => left.startMs - right.startMs);
  const first = ranked[0];
  const last = ranked[ranked.length - 1];
  if (first === undefined || last === undefined) return "No cycles yet";
  if (first.span === last.span) return first.span;
  return `${first.span} – ${last.span}`;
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
  if (duration >= 5 * DAY_MS && duration <= 9 * DAY_MS) {
    return `Week of ${dayMonth(start)}`;
  }
  if (duration > 0 && duration <= 36 * HOUR_MS) {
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

export function formatRhythmLabel(input: {
  readonly instantMs: number;
  readonly rhythmMs: number;
  readonly timeZone: string;
}): string {
  const parts = localPartsInZone(input.instantMs, input.timeZone);
  if (parts === null) return "";
  if (input.rhythmMs >= WEEK_MS) return dayMonth(parts);
  if (input.rhythmMs >= DAY_MS) {
    const weekday = weekdayShort(input.instantMs, input.timeZone);
    if (weekday === null) return dayMonth(parts);
    return `${weekday} ${dayMonth(parts)}`;
  }
  return `${pad2(parts.hour)}:${pad2(parts.minute)}`;
}

function weekdayShort(instantMs: number, timeZone: string): string | null {
  try {
    const weekday = new Intl.DateTimeFormat("en-GB", {
      timeZone,
      weekday: "short",
    }).format(new Date(instantMs));
    return weekday.length === 0 ? null : weekday;
  } catch {
    return null;
  }
}

function dayMonth(parts: LocalParts): string {
  const month = MONTHS[parts.month - 1];
  if (month === undefined) return String(parts.day);
  return `${String(parts.day)} ${month}`;
}

function pad2(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}
