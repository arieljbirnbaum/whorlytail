import { resolveInstantMs } from "../domain/datetime.ts";
import type { WireCycleRow, WireTrackRow } from "../domain/tracks.ts";

const MS_PER_HOUR = 60 * 60 * 1000;
const MS_PER_DAY = 24 * MS_PER_HOUR;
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

/**
 * Label ticks along a track at its rhythm, covering the visible time window.
 * Instant 0 of each tick is an integer multiple of rhythm relative to epoch —
 * enough for a stable rhythm read without inventing wall-clock calendars.
 */
export function rhythmLabels(input: {
  readonly rhythmMs: number;
  readonly viewedInstantMs: number;
  readonly alignY: number;
  readonly pxPerMs: number;
  readonly viewportTop: number;
  readonly viewportBottom: number;
}): readonly TimeLabel[] {
  const rhythmMs = Math.max(MS_PER_HOUR, input.rhythmMs);
  const topMs =
    input.viewedInstantMs + (input.viewportTop - input.alignY) / input.pxPerMs;
  const bottomMs =
    input.viewedInstantMs +
    (input.viewportBottom - input.alignY) / input.pxPerMs;
  const first = Math.floor(topMs / rhythmMs) * rhythmMs;
  const labels: TimeLabel[] = [];
  const maxLabels = 64;
  for (
    let instantMs = first, count = 0;
    instantMs <= bottomMs + rhythmMs && count < maxLabels;
    instantMs += rhythmMs, count += 1
  ) {
    if (instantMs < topMs - rhythmMs) continue;
    labels.push({
      instantMs,
      text: formatRhythmLabel(instantMs, rhythmMs),
    });
  }
  return labels;
}

export function formatRhythmLabel(instantMs: number, rhythmMs: number): string {
  const date = new Date(instantMs);
  if (rhythmMs >= MS_PER_WEEK) {
    return `W${isoWeekNumber(date)}`;
  }
  if (rhythmMs >= MS_PER_DAY) {
    return `${date.getUTCMonth() + 1}/${date.getUTCDate()}`;
  }
  if (rhythmMs >= MS_PER_HOUR) {
    return `${pad2(date.getUTCHours())}:${pad2(date.getUTCMinutes())}`;
  }
  return `${pad2(date.getUTCHours())}:${pad2(date.getUTCMinutes())}`;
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

function isoWeekNumber(date: Date): number {
  const target = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
  );
  const day = target.getUTCDay() || 7;
  target.setUTCDate(target.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(target.getUTCFullYear(), 0, 1));
  return Math.ceil(
    ((target.getTime() - yearStart.getTime()) / MS_PER_DAY + 1) / 7,
  );
}

function pad2(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}
