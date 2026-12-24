import {
  addLocalDaysMs,
  addLocalMinutesMs,
  dateTimeFromInstant,
  floorLocalHoursMs,
  localPartsInZone,
  MS_PER_DAY,
  MS_PER_HOUR,
  resolveInstantMs,
  rhythmKind,
  startOfLocalDayMs,
  startOfLocalIsoWeekMs,
} from "./datetime.ts";
import type { CycleInterval, WireTrackRow } from "./tracks.ts";
import { findCycleTrack } from "./tracks.ts";

const MS_PER_MINUTE = 60 * 1000;
const MS_PER_WEEK = 7 * MS_PER_DAY;

export type MsInterval = {
  readonly startMs: number;
  readonly endMs: number;
};

export type CyclePlacement = {
  readonly cycle: string;
  readonly interval: MsInterval;
};

export function msIntervalsOverlap(
  left: MsInterval,
  right: MsInterval,
): boolean {
  return left.startMs < right.endMs && right.startMs < left.endMs;
}

export function intervalFromMs(
  startMs: number,
  endMs: number,
  timeZone: string,
): CycleInterval | null {
  if (!(startMs < endMs)) return null;
  const startTime = dateTimeFromInstant(startMs, timeZone);
  const endTime = dateTimeFromInstant(endMs, timeZone);
  if (startTime === null || endTime === null) return null;
  return { startTime, endTime };
}

export function cycleIntervalMs(interval: CycleInterval): MsInterval | null {
  const startMs = resolveInstantMs(interval.startTime);
  const endMs = resolveInstantMs(interval.endTime);
  if (startMs === null || endMs === null) return null;
  return { startMs, endMs };
}

export function sameIntervalMinutes(
  left: CycleInterval,
  right: CycleInterval,
): boolean {
  const leftMs = cycleIntervalMs(left);
  const rightMs = cycleIntervalMs(right);
  if (leftMs === null || rightMs === null) return false;
  return (
    Math.floor(leftMs.startMs / MS_PER_MINUTE) ===
      Math.floor(rightMs.startMs / MS_PER_MINUTE) &&
    Math.floor(leftMs.endMs / MS_PER_MINUTE) ===
      Math.floor(rightMs.endMs / MS_PER_MINUTE)
  );
}

export function placementsOnTrack(
  track: WireTrackRow,
): readonly CyclePlacement[] {
  const rows: CyclePlacement[] = [];
  for (const cycle of track.cycles) {
    const interval = cycleIntervalMs(cycle.interval);
    if (interval === null) continue;
    rows.push({ cycle: cycle.cycle, interval });
  }
  rows.sort(
    (left, right) =>
      left.interval.startMs - right.interval.startMs ||
      left.cycle.localeCompare(right.cycle),
  );
  return rows;
}

export function findTrackRow(
  tracks: readonly WireTrackRow[],
  track: string,
): WireTrackRow | null {
  const row = tracks.find((item) => item.track === track);
  return row === undefined ? null : row;
}

export function findCyclePlacement(
  tracks: readonly WireTrackRow[],
  cycle: string,
): {
  readonly track: string;
  readonly interval: MsInterval;
} | null {
  const trackId = findCycleTrack(tracks, cycle);
  if (trackId === null) return null;
  const row = findTrackRow(tracks, trackId);
  if (row === null) return null;
  const found = row.cycles.find((item) => item.cycle === cycle);
  if (found === undefined) return null;
  const interval = cycleIntervalMs(found.interval);
  if (interval === null) return null;
  return { track: trackId, interval };
}

export function trackOverlapsInterval(input: {
  readonly track: WireTrackRow;
  readonly interval: MsInterval;
  readonly ignoreCycle: string | null;
}): boolean {
  for (const placement of placementsOnTrack(input.track)) {
    if (input.ignoreCycle !== null && placement.cycle === input.ignoreCycle) {
      continue;
    }
    if (msIntervalsOverlap(placement.interval, input.interval)) return true;
  }
  return false;
}

export function openGapContaining(input: {
  readonly track: WireTrackRow;
  readonly instantMs: number;
  readonly ignoreCycle: string | null;
}): MsInterval | null {
  const placements = placementsOnTrack(input.track).filter(
    (row) => input.ignoreCycle === null || row.cycle !== input.ignoreCycle,
  );
  let gapStart = Number.NEGATIVE_INFINITY;
  let gapEnd = Number.POSITIVE_INFINITY;
  for (const placement of placements) {
    if (placement.interval.endMs <= input.instantMs) {
      gapStart = Math.max(gapStart, placement.interval.endMs);
      continue;
    }
    if (placement.interval.startMs > input.instantMs) {
      gapEnd = Math.min(gapEnd, placement.interval.startMs);
      break;
    }
    return null;
  }
  return { startMs: gapStart, endMs: gapEnd };
}

export function snapInstantMs(input: {
  readonly instantMs: number;
  readonly rhythmMs: number;
  readonly timeZone: string;
}): number | null {
  const kind = rhythmKind(input.rhythmMs);
  if (kind === "week") {
    const dayStart = startOfLocalDayMs(input.instantMs, input.timeZone);
    if (dayStart === null) return null;
    const nextDay = addLocalDaysMs({
      instantMs: dayStart,
      days: 1,
      timeZone: input.timeZone,
    });
    if (nextDay === null) return dayStart;
    const midpoint = dayStart + (nextDay - dayStart) / 2;
    return input.instantMs >= midpoint ? nextDay : dayStart;
  }
  if (kind === "day") {
    const hourStart = floorLocalHoursMs({
      instantMs: input.instantMs,
      stepHours: 1,
      timeZone: input.timeZone,
    });
    if (hourStart === null) return null;
    const nextHour = addLocalMinutesMs({
      instantMs: hourStart,
      minutes: 60,
      timeZone: input.timeZone,
    });
    if (nextHour === null) return hourStart;
    const midpoint = hourStart + (nextHour - hourStart) / 2;
    return input.instantMs >= midpoint ? nextHour : hourStart;
  }
  const parts = localPartsInZone(input.instantMs, input.timeZone);
  if (parts === null) return null;
  const minute = Math.round(parts.minute / 15) * 15;
  if (minute === 60) {
    const hourFloor = resolveInstantMs({
      wall: {
        local: `${pad4(parts.year)}-${pad2(parts.month)}-${pad2(parts.day)}T${pad2(parts.hour)}:00:00`,
        timeZone: input.timeZone,
      },
    });
    if (hourFloor === null) return null;
    return addLocalMinutesMs({
      instantMs: hourFloor,
      minutes: 60,
      timeZone: input.timeZone,
    });
  }
  return resolveInstantMs({
    wall: {
      local: `${pad4(parts.year)}-${pad2(parts.month)}-${pad2(parts.day)}T${pad2(parts.hour)}:${pad2(minute)}:00`,
      timeZone: input.timeZone,
    },
  });
}

export function defaultCycleDurationMs(rhythmMs: number): number {
  const kind = rhythmKind(rhythmMs);
  if (kind === "week") {
    if (rhythmMs >= 80 * MS_PER_DAY) return 90 * MS_PER_DAY;
    if (rhythmMs >= 25 * MS_PER_DAY) return 30 * MS_PER_DAY;
    return MS_PER_WEEK;
  }
  if (kind === "day") return MS_PER_DAY;
  return Math.max(MS_PER_HOUR, rhythmMs);
}

export function defaultCycleAt(input: {
  readonly instantMs: number;
  readonly rhythmMs: number;
  readonly timeZone: string;
  readonly track: WireTrackRow;
}): MsInterval | null {
  const snapped = snapInstantMs({
    instantMs: input.instantMs,
    rhythmMs: input.rhythmMs,
    timeZone: input.timeZone,
  });
  if (snapped === null) return null;
  const kind = rhythmKind(input.rhythmMs);
  let startMs = snapped;
  if (kind === "week" && input.rhythmMs < 25 * MS_PER_DAY) {
    const weekStart = startOfLocalIsoWeekMs(snapped, input.timeZone);
    if (weekStart !== null) startMs = weekStart;
  } else if (kind === "day") {
    const dayStart = startOfLocalDayMs(snapped, input.timeZone);
    if (dayStart !== null) startMs = dayStart;
  }
  const duration = defaultCycleDurationMs(input.rhythmMs);
  let endMs = startMs + duration;
  if (kind === "week" && input.rhythmMs < 25 * MS_PER_DAY) {
    const weekEnd = addLocalDaysMs({
      instantMs: startMs,
      days: 7,
      timeZone: input.timeZone,
    });
    if (weekEnd !== null) endMs = weekEnd;
  } else if (kind === "day") {
    const dayEnd = addLocalDaysMs({
      instantMs: startMs,
      days: 1,
      timeZone: input.timeZone,
    });
    if (dayEnd !== null) endMs = dayEnd;
  }
  return fitIntervalInGap({
    track: input.track,
    interval: { startMs, endMs },
    ignoreCycle: null,
    minDurationMs: minDurationMs(input.rhythmMs),
  });
}

export function rangeFromDrag(input: {
  readonly originMs: number;
  readonly currentMs: number;
  readonly rhythmMs: number;
  readonly timeZone: string;
  readonly track: WireTrackRow;
}): MsInterval | null {
  const origin = snapInstantMs({
    instantMs: input.originMs,
    rhythmMs: input.rhythmMs,
    timeZone: input.timeZone,
  });
  const current = snapInstantMs({
    instantMs: input.currentMs,
    rhythmMs: input.rhythmMs,
    timeZone: input.timeZone,
  });
  if (origin === null || current === null) return null;
  const startMs = Math.min(origin, current);
  let endMs = Math.max(origin, current);
  const minSpan = minDurationMs(input.rhythmMs);
  if (endMs - startMs < minSpan) endMs = startMs + minSpan;
  return fitIntervalInGap({
    track: input.track,
    interval: { startMs, endMs },
    ignoreCycle: null,
    minDurationMs: minSpan,
  });
}

export function resizeCycleInterval(input: {
  readonly interval: MsInterval;
  readonly edge: "start" | "end";
  readonly instantMs: number;
  readonly rhythmMs: number;
  readonly timeZone: string;
  readonly track: WireTrackRow;
  readonly cycle: string;
}): { readonly interval: MsInterval; readonly constrained: boolean } | null {
  const snapped = snapInstantMs({
    instantMs: input.instantMs,
    rhythmMs: input.rhythmMs,
    timeZone: input.timeZone,
  });
  if (snapped === null) return null;
  const minSpan = minDurationMs(input.rhythmMs);
  const gap = openGapContaining({
    track: input.track,
    instantMs: input.interval.startMs,
    ignoreCycle: input.cycle,
  });
  if (gap === null) return null;
  let startMs = input.interval.startMs;
  let endMs = input.interval.endMs;
  if (input.edge === "start") {
    startMs = Math.min(snapped, endMs - minSpan);
    if (Number.isFinite(gap.startMs)) {
      startMs = Math.max(startMs, gap.startMs);
    }
    startMs = Math.min(startMs, endMs - minSpan);
  } else {
    endMs = Math.max(snapped, startMs + minSpan);
    if (Number.isFinite(gap.endMs)) {
      endMs = Math.min(endMs, gap.endMs);
    }
    endMs = Math.max(endMs, startMs + minSpan);
  }
  if (!(startMs < endMs) || endMs - startMs < minSpan) return null;
  const wantedStart = input.edge === "start" ? snapped : input.interval.startMs;
  const wantedEnd = input.edge === "end" ? snapped : input.interval.endMs;
  return {
    interval: { startMs, endMs },
    constrained: startMs !== wantedStart || endMs !== wantedEnd,
  };
}

export function moveCycleInterval(input: {
  readonly interval: MsInterval;
  readonly deltaMs: number;
  readonly rhythmMs: number;
  readonly timeZone: string;
  readonly track: WireTrackRow;
  readonly cycle: string;
}): { readonly interval: MsInterval; readonly constrained: boolean } | null {
  const rawStart = input.interval.startMs + input.deltaMs;
  const snappedStart = snapInstantMs({
    instantMs: rawStart,
    rhythmMs: input.rhythmMs,
    timeZone: input.timeZone,
  });
  if (snappedStart === null) return null;
  const shiftedEnd = localEndAfterStart({
    interval: input.interval,
    newStartMs: snappedStart,
    timeZone: input.timeZone,
  });
  if (shiftedEnd === null) return null;
  const attempted = {
    startMs: snappedStart,
    endMs: shiftedEnd,
  };
  const fitted = fitIntervalInGap({
    track: input.track,
    interval: attempted,
    ignoreCycle: input.cycle,
    minDurationMs: minDurationMs(input.rhythmMs),
  });
  if (fitted === null) return null;
  return {
    interval: fitted,
    constrained:
      fitted.startMs !== attempted.startMs || fitted.endMs !== attempted.endMs,
  };
}

export function fitIntervalInGap(input: {
  readonly track: WireTrackRow;
  readonly interval: MsInterval;
  readonly ignoreCycle: string | null;
  readonly minDurationMs: number;
}): MsInterval | null {
  const mid = (input.interval.startMs + input.interval.endMs) / 2;
  const gap = openGapContaining({
    track: input.track,
    instantMs: mid,
    ignoreCycle: input.ignoreCycle,
  });
  if (gap === null) {
    const startGap = openGapContaining({
      track: input.track,
      instantMs: input.interval.startMs,
      ignoreCycle: input.ignoreCycle,
    });
    if (startGap === null) return null;
    return clampToGap(input.interval, startGap, input.minDurationMs);
  }
  return clampToGap(input.interval, gap, input.minDurationMs);
}

function clampToGap(
  interval: MsInterval,
  gap: MsInterval,
  minDurationMs: number,
): MsInterval | null {
  const gapSpan =
    Number.isFinite(gap.startMs) && Number.isFinite(gap.endMs)
      ? gap.endMs - gap.startMs
      : Number.POSITIVE_INFINITY;
  if (gapSpan < minDurationMs) return null;
  let startMs = interval.startMs;
  let endMs = interval.endMs;
  if (Number.isFinite(gap.startMs) && startMs < gap.startMs) {
    const shift = gap.startMs - startMs;
    startMs += shift;
    endMs += shift;
  }
  if (Number.isFinite(gap.endMs) && endMs > gap.endMs) {
    const shift = endMs - gap.endMs;
    startMs -= shift;
    endMs -= shift;
  }
  if (Number.isFinite(gap.startMs) && startMs < gap.startMs) {
    startMs = gap.startMs;
  }
  if (Number.isFinite(gap.endMs) && endMs > gap.endMs) {
    endMs = gap.endMs;
  }
  if (endMs - startMs < minDurationMs) return null;
  return { startMs, endMs };
}

export function minDurationMs(rhythmMs: number): number {
  const kind = rhythmKind(rhythmMs);
  if (kind === "week") return MS_PER_DAY;
  if (kind === "day") return MS_PER_HOUR;
  return 15 * MS_PER_MINUTE;
}

function localEndAfterStart(input: {
  readonly interval: MsInterval;
  readonly newStartMs: number;
  readonly timeZone: string;
}): number | null {
  const oldStart = localPartsInZone(input.interval.startMs, input.timeZone);
  const oldEnd = localPartsInZone(input.interval.endMs, input.timeZone);
  const nextStart = localPartsInZone(input.newStartMs, input.timeZone);
  if (oldStart === null || oldEnd === null || nextStart === null) return null;
  const startDay = Date.UTC(oldStart.year, oldStart.month - 1, oldStart.day);
  const endDay = Date.UTC(oldEnd.year, oldEnd.month - 1, oldEnd.day);
  const dayDelta = Math.round((endDay - startDay) / MS_PER_DAY);
  const shifted = new Date(
    Date.UTC(nextStart.year, nextStart.month - 1, nextStart.day + dayDelta),
  );
  return resolveInstantMs({
    wall: {
      local: `${pad4(shifted.getUTCFullYear())}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(shifted.getUTCDate())}T${pad2(oldEnd.hour)}:${pad2(oldEnd.minute)}:${pad2(oldEnd.second)}`,
      timeZone: input.timeZone,
    },
  });
}

function pad2(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

function pad4(value: number): string {
  if (value < 10) return `000${value}`;
  if (value < 100) return `00${value}`;
  if (value < 1000) return `0${value}`;
  return String(value);
}
