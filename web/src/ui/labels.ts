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

export function goalStateLabel(state: GoalState): string {
  if (state === "needsAction") return "Needs action";
  if (state === "inProgress") return "In progress";
  if (state === "completed") return "Completed";
  return "Cancelled";
}

export function trackLabel(index: number): string {
  return `Track ${String(index + 1)}`;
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
  if (duration > 0 && duration <= 36 * 60 * 60 * 1000) {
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
  for (const [index, track] of input.tracks.entries()) {
    for (const cycle of track.cycles) {
      if (cycle.cycle !== input.cycle) continue;
      const span = cycleSpanLabel({
        startMs: resolveInstantMs(cycle.interval.startTime),
        endMs: resolveInstantMs(cycle.interval.endTime),
        timeZone: input.timeZone,
      });
      return `${trackLabel(index)} · ${span}`;
    }
  }
  return "Cycle";
}

export function trackIndexOf(
  tracks: readonly WireTrackRow[],
  trackId: string,
): number {
  const index = tracks.findIndex((row) => row.track === trackId);
  return Math.max(index, 0);
}

function dayMonth(parts: LocalParts): string {
  const month = MONTHS[parts.month - 1];
  if (month === undefined) return String(parts.day);
  return `${String(parts.day)} ${month}`;
}
