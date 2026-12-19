import {
  addLocalDaysMs,
  floorLocalHoursMs,
  MS_PER_DAY,
  MS_PER_HOUR,
  resolveInstantMs,
  rhythmKind,
  startOfLocalDayMs,
  startOfLocalIsoWeekMs,
} from "../domain/datetime.ts";
import type { WireCycleRow, WireTrackRow } from "../domain/tracks.ts";
import { formatRhythmLabel } from "../ui/labels.ts";

const MS_PER_WEEK = 7 * MS_PER_DAY;

/** Target pixel height of one rhythm unit (a typical cycle on that track). */
export const RHYTHM_HEIGHT_PX = 96;

/** Minimum column width before the viewport shows a track subset. */
export const TRACK_MIN_WIDTH_PX = 148;

export type TrackScale = {
  readonly track: string;
  readonly rhythmMs: number;
  readonly pxPerMs: number;
};

export type CalendarCamera = {
  /** Instant mapped to the shared horizontal align line. */
  readonly viewedInstantMs: number;
  /** Left edge of the track strip in scene pixels (subset scrolling). */
  readonly trackOriginX: number;
};

export type TrackColumnLayout = {
  readonly track: string;
  readonly x: number;
  readonly width: number;
  readonly scale: TrackScale;
  readonly visible: boolean;
};

export type CycleBounds = {
  readonly cycle: string;
  readonly startMs: number;
  readonly endMs: number;
};

export type TimeLabel = {
  readonly instantMs: number;
  readonly text: string;
};

/**
 * Median cycle duration on a track, or a hierarchy fallback when empty.
 * Earlier tracks in plan order are coarser (longer rhythm).
 */
export function trackRhythmMs(track: WireTrackRow, trackIndex: number): number {
  const durations: number[] = [];
  for (const cycle of track.cycles) {
    const bounds = cycleBoundsMs(cycle);
    if (bounds === null) continue;
    const span = bounds.endMs - bounds.startMs;
    if (span > 0) durations.push(span);
  }
  if (durations.length > 0) return medianPositive(durations);
  return fallbackRhythmMs(trackIndex);
}

export function trackScaleFromRhythm(input: {
  readonly track: string;
  readonly rhythmMs: number;
  readonly rhythmHeightPx: number;
}): TrackScale {
  const rhythmMs = Math.max(MS_PER_HOUR, input.rhythmMs);
  return {
    track: input.track,
    rhythmMs,
    pxPerMs: input.rhythmHeightPx / rhythmMs,
  };
}

export function scalesForTracks(input: {
  readonly tracks: readonly WireTrackRow[];
  readonly rhythmHeightPx: number;
}): readonly TrackScale[] {
  return input.tracks.map((track, index) =>
    trackScaleFromRhythm({
      track: track.track,
      rhythmMs: trackRhythmMs(track, index),
      rhythmHeightPx: input.rhythmHeightPx,
    }),
  );
}

/** Pixel Y of an instant on a track, given the shared viewed instant on the align line. */
export function instantToY(input: {
  readonly instantMs: number;
  readonly viewedInstantMs: number;
  readonly alignY: number;
  readonly pxPerMs: number;
}): number {
  return (
    input.alignY + (input.instantMs - input.viewedInstantMs) * input.pxPerMs
  );
}

/** Shared Δt from a pixel scroll on the centered track's scale. */
export type ScrollDelta = {
  readonly deltaViewedInstantMs: number;
};

export function scrollDeltaFromPixels(input: {
  readonly deltaYPx: number;
  readonly centeredPxPerMs: number;
}): ScrollDelta {
  if (input.centeredPxPerMs <= 0) {
    return { deltaViewedInstantMs: 0 };
  }
  return {
    deltaViewedInstantMs: input.deltaYPx / input.centeredPxPerMs,
  };
}

export function applyScrollDelta(input: {
  readonly camera: CalendarCamera;
  readonly delta: ScrollDelta;
}): CalendarCamera {
  return {
    viewedInstantMs:
      input.camera.viewedInstantMs + input.delta.deltaViewedInstantMs,
    trackOriginX: input.camera.trackOriginX,
  };
}

export function jumpCameraToNow(input: {
  readonly camera: CalendarCamera;
  readonly nowMs: number;
}): CalendarCamera {
  return {
    viewedInstantMs: input.nowMs,
    trackOriginX: input.camera.trackOriginX,
  };
}

export function jumpCameraToInstant(input: {
  readonly camera: CalendarCamera;
  readonly instantMs: number;
}): CalendarCamera {
  return {
    viewedInstantMs: input.instantMs,
    trackOriginX: input.camera.trackOriginX,
  };
}

export function layoutTrackColumns(input: {
  readonly scales: readonly TrackScale[];
  readonly viewportWidth: number;
  readonly padX: number;
  readonly minColumnWidth: number;
  readonly trackOriginX: number;
}): readonly TrackColumnLayout[] {
  const count = input.scales.length;
  if (count === 0) return [];
  const inner = Math.max(1, input.viewportWidth - input.padX * 2);
  const equalWidth = inner / count;
  const columnWidth = Math.max(input.minColumnWidth, equalWidth);
  const layouts: TrackColumnLayout[] = [];
  for (const [index, scale] of input.scales.entries()) {
    const x = input.padX + index * columnWidth - input.trackOriginX;
    const right = x + columnWidth;
    const visible = right > 0 && x < input.viewportWidth;
    layouts.push({
      track: scale.track,
      x,
      width: columnWidth,
      scale,
      visible,
    });
  }
  return layouts;
}

/** Clamp horizontal origin so columns stay reachable. */
export function clampTrackOriginX(input: {
  readonly trackOriginX: number;
  readonly trackCount: number;
  readonly viewportWidth: number;
  readonly padX: number;
  readonly minColumnWidth: number;
}): number {
  if (input.trackCount <= 0) return 0;
  const inner = Math.max(1, input.viewportWidth - input.padX * 2);
  const equalWidth = inner / input.trackCount;
  const columnWidth = Math.max(input.minColumnWidth, equalWidth);
  const total = input.trackCount * columnWidth;
  const maxOrigin = Math.max(0, total - inner);
  if (input.trackOriginX < 0) return 0;
  if (input.trackOriginX > maxOrigin) return maxOrigin;
  return input.trackOriginX;
}

/** Track nearest the viewport's horizontal center (centered scale for scroll). */
export function centeredTrackIndex(input: {
  readonly columns: readonly TrackColumnLayout[];
  readonly viewportWidth: number;
}): number {
  if (input.columns.length === 0) return 0;
  const centerX = input.viewportWidth / 2;
  let bestIndex = 0;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const [index, column] of input.columns.entries()) {
    const mid = column.x + column.width / 2;
    const distance = Math.abs(mid - centerX);
    if (distance < bestDistance) {
      bestDistance = distance;
      bestIndex = index;
    }
  }
  return bestIndex;
}

export function cycleBoundsMs(cycle: WireCycleRow): CycleBounds | null {
  const startMs = resolveInstantMs(cycle.interval.startTime);
  const endMs = resolveInstantMs(cycle.interval.endTime);
  if (startMs === null || endMs === null) return null;
  return { cycle: cycle.cycle, startMs, endMs };
}

export function cycleTrackAndCenter(input: {
  readonly tracks: readonly WireTrackRow[];
  readonly cycle: string;
}): { readonly track: string; readonly instantMs: number } | null {
  for (const track of input.tracks) {
    for (const cycle of track.cycles) {
      if (cycle.cycle !== input.cycle) continue;
      const bounds = cycleBoundsMs(cycle);
      if (bounds === null) return null;
      return {
        track: track.track,
        instantMs: (bounds.startMs + bounds.endMs) / 2,
      };
    }
  }
  return null;
}

export function jumpCameraToCycle(input: {
  readonly camera: CalendarCamera;
  readonly tracks: readonly WireTrackRow[];
  readonly cycle: string;
  readonly viewportWidth: number;
  readonly padX: number;
  readonly minColumnWidth: number;
}): CalendarCamera | null {
  const found = cycleTrackAndCenter({
    tracks: input.tracks,
    cycle: input.cycle,
  });
  if (found === null) return null;
  const scales = scalesForTracks({
    tracks: input.tracks,
    rhythmHeightPx: RHYTHM_HEIGHT_PX,
  });
  const index = scales.findIndex((scale) => scale.track === found.track);
  const origin =
    index < 0
      ? input.camera.trackOriginX
      : clampTrackOriginX({
          trackOriginX: originForTrackColumn({
            index,
            trackCount: scales.length,
            viewportWidth: input.viewportWidth,
            padX: input.padX,
            minColumnWidth: input.minColumnWidth,
          }),
          trackCount: scales.length,
          viewportWidth: input.viewportWidth,
          padX: input.padX,
          minColumnWidth: input.minColumnWidth,
        });
  return {
    viewedInstantMs: found.instantMs,
    trackOriginX: origin,
  };
}

function originForTrackColumn(input: {
  readonly index: number;
  readonly trackCount: number;
  readonly viewportWidth: number;
  readonly padX: number;
  readonly minColumnWidth: number;
}): number {
  const inner = Math.max(1, input.viewportWidth - input.padX * 2);
  const equalWidth = inner / Math.max(1, input.trackCount);
  const columnWidth = Math.max(input.minColumnWidth, equalWidth);
  return input.index * columnWidth - Math.max(0, (inner - columnWidth) / 2);
}

export function rhythmLabels(input: {
  readonly rhythmMs: number;
  readonly viewedInstantMs: number;
  readonly alignY: number;
  readonly pxPerMs: number;
  readonly viewportTop: number;
  readonly viewportBottom: number;
  readonly timeZone: string;
}): readonly TimeLabel[] {
  const rhythmMs = Math.max(MS_PER_HOUR, input.rhythmMs);
  const topMs =
    input.viewedInstantMs + (input.viewportTop - input.alignY) / input.pxPerMs;
  const bottomMs =
    input.viewedInstantMs +
    (input.viewportBottom - input.alignY) / input.pxPerMs;
  const first = firstRhythmTickMs({
    topMs,
    rhythmMs,
    timeZone: input.timeZone,
  });
  const labels: TimeLabel[] = [];
  const maxLabels = 64;
  let instantMs = first;
  for (let count = 0; count < maxLabels; count += 1) {
    if (instantMs > bottomMs + rhythmMs) break;
    if (instantMs >= topMs - rhythmMs) {
      labels.push({
        instantMs,
        text: formatRhythmLabel({
          instantMs,
          rhythmMs,
          timeZone: input.timeZone,
        }),
      });
    }
    const next = nextRhythmTickMs({
      instantMs,
      rhythmMs,
      timeZone: input.timeZone,
    });
    if (next === null || next <= instantMs) break;
    instantMs = next;
  }
  return labels;
}

function firstRhythmTickMs(input: {
  readonly topMs: number;
  readonly rhythmMs: number;
  readonly timeZone: string;
}): number {
  const aligned = floorRhythmTickMs({
    instantMs: input.topMs,
    rhythmMs: input.rhythmMs,
    timeZone: input.timeZone,
  });
  const previous = previousRhythmTickMs({
    instantMs: aligned,
    rhythmMs: input.rhythmMs,
    timeZone: input.timeZone,
  });
  if (previous !== null && previous >= input.topMs - input.rhythmMs) {
    return previous;
  }
  return aligned;
}

function floorRhythmTickMs(input: {
  readonly instantMs: number;
  readonly rhythmMs: number;
  readonly timeZone: string;
}): number {
  const kind = rhythmKind(input.rhythmMs);
  if (kind === "week") {
    const weekStart = startOfLocalIsoWeekMs(input.instantMs, input.timeZone);
    if (weekStart !== null) return weekStart;
  } else if (kind === "day") {
    const dayStart = startOfLocalDayMs(input.instantMs, input.timeZone);
    if (dayStart !== null) return dayStart;
  } else {
    const hourStart = floorLocalHoursMs({
      instantMs: input.instantMs,
      stepHours: hourStep(input.rhythmMs),
      timeZone: input.timeZone,
    });
    if (hourStart !== null) return hourStart;
  }
  return Math.floor(input.instantMs / input.rhythmMs) * input.rhythmMs;
}

function nextRhythmTickMs(input: {
  readonly instantMs: number;
  readonly rhythmMs: number;
  readonly timeZone: string;
}): number | null {
  const kind = rhythmKind(input.rhythmMs);
  if (kind === "week") {
    return addLocalDaysMs({
      instantMs: input.instantMs,
      days: 7 * Math.max(1, Math.round(input.rhythmMs / MS_PER_WEEK)),
      timeZone: input.timeZone,
    });
  }
  if (kind === "day") {
    return addLocalDaysMs({
      instantMs: input.instantMs,
      days: Math.max(1, Math.round(input.rhythmMs / MS_PER_DAY)),
      timeZone: input.timeZone,
    });
  }
  return input.instantMs + hourStep(input.rhythmMs) * MS_PER_HOUR;
}

function previousRhythmTickMs(input: {
  readonly instantMs: number;
  readonly rhythmMs: number;
  readonly timeZone: string;
}): number | null {
  const kind = rhythmKind(input.rhythmMs);
  if (kind === "week") {
    return addLocalDaysMs({
      instantMs: input.instantMs,
      days: -7 * Math.max(1, Math.round(input.rhythmMs / MS_PER_WEEK)),
      timeZone: input.timeZone,
    });
  }
  if (kind === "day") {
    return addLocalDaysMs({
      instantMs: input.instantMs,
      days: -Math.max(1, Math.round(input.rhythmMs / MS_PER_DAY)),
      timeZone: input.timeZone,
    });
  }
  return input.instantMs - hourStep(input.rhythmMs) * MS_PER_HOUR;
}

function hourStep(rhythmMs: number): number {
  return Math.max(1, Math.round(rhythmMs / MS_PER_HOUR));
}

function fallbackRhythmMs(trackIndex: number): number {
  if (trackIndex <= 0) return MS_PER_WEEK;
  if (trackIndex === 1) return MS_PER_DAY;
  return MS_PER_HOUR * 6;
}

function medianPositive(values: readonly number[]): number {
  const sorted = [...values].sort((left, right) => left - right);
  const mid = Math.floor(sorted.length / 2);
  const evenHigh = sorted[mid];
  const evenLow = sorted[mid - 1];
  if (sorted.length % 2 === 1) {
    if (evenHigh === undefined) return MS_PER_DAY;
    return evenHigh;
  }
  if (evenLow === undefined || evenHigh === undefined) return MS_PER_DAY;
  return (evenLow + evenHigh) / 2;
}
