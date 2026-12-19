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

/** Floor width for a compressed peripheral track when the scale axis is zoomed. */
export const TRACK_COMPRESSED_MIN_WIDTH_PX = 72;

export const TIME_ZOOM_MIN = 0.4;
export const TIME_ZOOM_MAX = 4;
export const SCALE_ZOOM_MIN = 1;
export const SCALE_ZOOM_MAX = 3.2;
export const DEFAULT_TIME_ZOOM = 1;
export const DEFAULT_SCALE_ZOOM = 1;

const SCALE_FOCUS_SIGMA = 0.85;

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
  /** Multiplier on the default rhythm height; shared across tracks. */
  readonly timeZoom: number;
  /** Multiplier that widens the focused scale and compresses neighbors. */
  readonly scaleZoom: number;
  /** Continuous display-track index held at the scale-axis focus. */
  readonly scaleFocus: number;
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

export type ScenePoint = {
  readonly x: number;
  readonly y: number;
};

export type NowEdgeTick = {
  readonly x: number;
  readonly y: number;
  readonly direction: "up" | "down";
};

export type NowPolyline = {
  readonly points: readonly ScenePoint[];
  readonly edgeTick: NowEdgeTick | null;
  readonly labelAt: ScenePoint | null;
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

export function tracksForCalendar(
  tracks: readonly WireTrackRow[],
): readonly WireTrackRow[] {
  const ranked = tracks.map((track, index) => ({
    track,
    index,
    rhythmMs: trackRhythmMs(track, index),
  }));
  ranked.sort((left, right) => {
    if (right.rhythmMs !== left.rhythmMs) return right.rhythmMs - left.rhythmMs;
    return left.index - right.index;
  });
  return ranked.map((row) => row.track);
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

export function rhythmHeightPx(timeZoom: number): number {
  return RHYTHM_HEIGHT_PX * clampTimeZoom(timeZoom);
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

export function defaultScaleFocus(trackCount: number): number {
  if (trackCount <= 1) return 0;
  return (trackCount - 1) / 2;
}

export function defaultCalendarCamera(input: {
  readonly nowMs: number;
  readonly trackCount: number;
}): CalendarCamera {
  return {
    viewedInstantMs: input.nowMs,
    trackOriginX: 0,
    timeZoom: DEFAULT_TIME_ZOOM,
    scaleZoom: DEFAULT_SCALE_ZOOM,
    scaleFocus: defaultScaleFocus(input.trackCount),
  };
}

export function resetScaleFraming(input: {
  readonly camera: CalendarCamera;
  readonly trackCount: number;
}): CalendarCamera {
  return {
    viewedInstantMs: input.camera.viewedInstantMs,
    trackOriginX: 0,
    timeZoom: DEFAULT_TIME_ZOOM,
    scaleZoom: DEFAULT_SCALE_ZOOM,
    scaleFocus: defaultScaleFocus(input.trackCount),
  };
}

export function clampTimeZoom(timeZoom: number): number {
  if (timeZoom < TIME_ZOOM_MIN) return TIME_ZOOM_MIN;
  if (timeZoom > TIME_ZOOM_MAX) return TIME_ZOOM_MAX;
  return timeZoom;
}

export function clampScaleZoom(scaleZoom: number): number {
  if (scaleZoom < SCALE_ZOOM_MIN) return SCALE_ZOOM_MIN;
  if (scaleZoom > SCALE_ZOOM_MAX) return SCALE_ZOOM_MAX;
  return scaleZoom;
}

export function clampScaleFocus(input: {
  readonly scaleFocus: number;
  readonly trackCount: number;
}): number {
  if (input.trackCount <= 1) return 0;
  const maxFocus = input.trackCount - 1;
  if (input.scaleFocus < 0) return 0;
  if (input.scaleFocus > maxFocus) return maxFocus;
  return input.scaleFocus;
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

export function yToInstant(input: {
  readonly y: number;
  readonly viewedInstantMs: number;
  readonly alignY: number;
  readonly pxPerMs: number;
}): number {
  if (input.pxPerMs === 0) return input.viewedInstantMs;
  return input.viewedInstantMs + (input.y - input.alignY) / input.pxPerMs;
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
    timeZoom: input.camera.timeZoom,
    scaleZoom: input.camera.scaleZoom,
    scaleFocus: input.camera.scaleFocus,
  };
}

export function jumpCameraToNow(input: {
  readonly camera: CalendarCamera;
  readonly nowMs: number;
}): CalendarCamera {
  return {
    viewedInstantMs: input.nowMs,
    trackOriginX: input.camera.trackOriginX,
    timeZoom: input.camera.timeZoom,
    scaleZoom: input.camera.scaleZoom,
    scaleFocus: input.camera.scaleFocus,
  };
}

export function zoomTimeAt(input: {
  readonly camera: CalendarCamera;
  readonly factor: number;
  readonly cursorY: number;
  readonly alignY: number;
  readonly pxPerMs: number;
}): CalendarCamera {
  const nextZoom = clampTimeZoom(input.camera.timeZoom * input.factor);
  if (nextZoom === input.camera.timeZoom) return input.camera;
  const zoomRatio = nextZoom / input.camera.timeZoom;
  const nextPxPerMs = input.pxPerMs * zoomRatio;
  const anchoredInstantMs = yToInstant({
    y: input.cursorY,
    viewedInstantMs: input.camera.viewedInstantMs,
    alignY: input.alignY,
    pxPerMs: input.pxPerMs,
  });
  const viewedInstantMs =
    nextPxPerMs === 0
      ? anchoredInstantMs
      : anchoredInstantMs - (input.cursorY - input.alignY) / nextPxPerMs;
  return {
    viewedInstantMs,
    trackOriginX: input.camera.trackOriginX,
    timeZoom: nextZoom,
    scaleZoom: input.camera.scaleZoom,
    scaleFocus: input.camera.scaleFocus,
  };
}

export function zoomScaleAt(input: {
  readonly camera: CalendarCamera;
  readonly factor: number;
  readonly focusIndex: number;
  readonly trackCount: number;
}): CalendarCamera {
  const nextZoom = clampScaleZoom(input.camera.scaleZoom * input.factor);
  return {
    viewedInstantMs: input.camera.viewedInstantMs,
    trackOriginX: input.camera.trackOriginX,
    timeZoom: input.camera.timeZoom,
    scaleZoom: nextZoom,
    scaleFocus: clampScaleFocus({
      scaleFocus: input.focusIndex,
      trackCount: input.trackCount,
    }),
  };
}

export function panScaleFocus(input: {
  readonly camera: CalendarCamera;
  readonly deltaFocus: number;
  readonly trackCount: number;
}): CalendarCamera {
  return {
    viewedInstantMs: input.camera.viewedInstantMs,
    trackOriginX: input.camera.trackOriginX,
    timeZoom: input.camera.timeZoom,
    scaleZoom: input.camera.scaleZoom,
    scaleFocus: clampScaleFocus({
      scaleFocus: input.camera.scaleFocus + input.deltaFocus,
      trackCount: input.trackCount,
    }),
  };
}

export function columnWidths(input: {
  readonly trackCount: number;
  readonly viewportWidth: number;
  readonly padX: number;
  readonly minColumnWidth: number;
  readonly compressedMinWidth: number;
  readonly scaleZoom: number;
  readonly scaleFocus: number;
}): readonly number[] {
  const count = input.trackCount;
  if (count === 0) return [];
  const inner = Math.max(1, input.viewportWidth - input.padX * 2);
  const scaleZoom = clampScaleZoom(input.scaleZoom);
  if (scaleZoom <= SCALE_ZOOM_MIN) {
    const equalWidth = inner / count;
    const columnWidth = Math.max(input.minColumnWidth, equalWidth);
    return Array.from({ length: count }, () => columnWidth);
  }
  const focus = clampScaleFocus({
    scaleFocus: input.scaleFocus,
    trackCount: count,
  });
  const weights: number[] = [];
  let weightSum = 0;
  for (let index = 0; index < count; index += 1) {
    const distance = index - focus;
    const bump = Math.exp(
      -(distance * distance) / (2 * SCALE_FOCUS_SIGMA * SCALE_FOCUS_SIGMA),
    );
    const weight = 1 + (scaleZoom - 1) * bump;
    weights.push(weight);
    weightSum += weight;
  }
  const widths: number[] = [];
  for (const weight of weights) {
    const raw = (inner * weight) / weightSum;
    widths.push(Math.max(input.compressedMinWidth, raw));
  }
  return widths;
}

export function layoutTrackColumns(input: {
  readonly scales: readonly TrackScale[];
  readonly viewportWidth: number;
  readonly padX: number;
  readonly minColumnWidth: number;
  readonly compressedMinWidth: number;
  readonly trackOriginX: number;
  readonly scaleZoom: number;
  readonly scaleFocus: number;
}): readonly TrackColumnLayout[] {
  const widths = columnWidths({
    trackCount: input.scales.length,
    viewportWidth: input.viewportWidth,
    padX: input.padX,
    minColumnWidth: input.minColumnWidth,
    compressedMinWidth: input.compressedMinWidth,
    scaleZoom: input.scaleZoom,
    scaleFocus: input.scaleFocus,
  });
  const layouts: TrackColumnLayout[] = [];
  let cursor = input.padX - input.trackOriginX;
  for (const [index, scale] of input.scales.entries()) {
    const width = widths[index];
    if (width === undefined) continue;
    const x = cursor;
    const right = x + width;
    const visible = right > 0 && x < input.viewportWidth;
    layouts.push({
      track: scale.track,
      x,
      width,
      scale,
      visible,
    });
    cursor += width;
  }
  return layouts;
}

export function trackStripWidth(input: {
  readonly trackCount: number;
  readonly viewportWidth: number;
  readonly padX: number;
  readonly minColumnWidth: number;
  readonly compressedMinWidth: number;
  readonly scaleZoom: number;
  readonly scaleFocus: number;
}): number {
  const widths = columnWidths(input);
  let total = 0;
  for (const width of widths) total += width;
  return total;
}

/** Clamp horizontal origin so columns stay reachable. */
export function clampTrackOriginX(input: {
  readonly trackOriginX: number;
  readonly trackCount: number;
  readonly viewportWidth: number;
  readonly padX: number;
  readonly minColumnWidth: number;
  readonly compressedMinWidth: number;
  readonly scaleZoom: number;
  readonly scaleFocus: number;
}): number {
  if (input.trackCount <= 0) return 0;
  const inner = Math.max(1, input.viewportWidth - input.padX * 2);
  const total = trackStripWidth({
    trackCount: input.trackCount,
    viewportWidth: input.viewportWidth,
    padX: input.padX,
    minColumnWidth: input.minColumnWidth,
    compressedMinWidth: input.compressedMinWidth,
    scaleZoom: input.scaleZoom,
    scaleFocus: input.scaleFocus,
  });
  const maxOrigin = Math.max(0, total - inner);
  if (input.trackOriginX < 0) return 0;
  if (input.trackOriginX > maxOrigin) return maxOrigin;
  return input.trackOriginX;
}

export function originToCenterFocus(input: {
  readonly viewportWidth: number;
  readonly padX: number;
  readonly columns: readonly TrackColumnLayout[];
  readonly scaleFocus: number;
}): number {
  if (input.columns.length === 0) return 0;
  const focus = clampScaleFocus({
    scaleFocus: input.scaleFocus,
    trackCount: input.columns.length,
  });
  const leftIndex = Math.floor(focus);
  const rightIndex = Math.min(input.columns.length - 1, Math.ceil(focus));
  const left = input.columns[leftIndex];
  const right = input.columns[rightIndex];
  if (left === undefined || right === undefined) return 0;
  const mix = focus - leftIndex;
  const leftMid = left.x + left.width / 2;
  const rightMid = right.x + right.width / 2;
  const focusMid = leftMid + mix * (rightMid - leftMid);
  const viewportCenter = input.viewportWidth / 2;
  return focusMid - viewportCenter;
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

export function trackIndexAtX(input: {
  readonly columns: readonly TrackColumnLayout[];
  readonly x: number;
}): number {
  if (input.columns.length === 0) return 0;
  for (const [index, column] of input.columns.entries()) {
    if (input.x >= column.x && input.x < column.x + column.width) return index;
  }
  const first = input.columns[0];
  const last = input.columns[input.columns.length - 1];
  if (first !== undefined && input.x < first.x) return 0;
  if (last !== undefined) return input.columns.length - 1;
  return 0;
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
          compressedMinWidth: TRACK_COMPRESSED_MIN_WIDTH_PX,
          scaleZoom: input.camera.scaleZoom,
          scaleFocus: input.camera.scaleFocus,
        });
  return {
    viewedInstantMs: found.instantMs,
    trackOriginX: origin,
    timeZoom: input.camera.timeZoom,
    scaleZoom: input.camera.scaleZoom,
    scaleFocus: input.camera.scaleFocus,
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

export function clampNowY(input: {
  readonly nowY: number;
  readonly viewportTop: number;
  readonly viewportBottom: number;
}): number {
  if (input.nowY < input.viewportTop) return input.viewportTop;
  if (input.nowY > input.viewportBottom) return input.viewportBottom;
  return input.nowY;
}

export function nowPolyline(input: {
  readonly columns: readonly TrackColumnLayout[];
  readonly nowMs: number;
  readonly viewedInstantMs: number;
  readonly alignY: number;
  readonly viewportTop: number;
  readonly viewportBottom: number;
  readonly columnGap: number;
}): NowPolyline {
  const visible = input.columns.filter((column) => column.visible);
  if (visible.length === 0) {
    return { points: [], edgeTick: null, labelAt: null };
  }
  const points: ScenePoint[] = [];
  let lastOffscreen: {
    readonly column: TrackColumnLayout;
    readonly nowY: number;
    readonly drawnY: number;
  } | null = null;
  let previousRight: number | null = null;
  let previousDrawnY: number | null = null;
  for (const column of visible) {
    const inner = Math.max(24, column.width - input.columnGap);
    const nowY = instantToY({
      instantMs: input.nowMs,
      viewedInstantMs: input.viewedInstantMs,
      alignY: input.alignY,
      pxPerMs: column.scale.pxPerMs,
    });
    const drawnY = clampNowY({
      nowY,
      viewportTop: input.viewportTop,
      viewportBottom: input.viewportBottom,
    });
    const left = column.x;
    const right = column.x + inner;
    if (previousRight !== null && previousDrawnY !== null) {
      points.push({ x: previousRight, y: previousDrawnY });
      points.push({ x: left, y: drawnY });
    }
    points.push({ x: left, y: drawnY });
    points.push({ x: right, y: drawnY });
    previousRight = right;
    previousDrawnY = drawnY;
    if (nowY < input.viewportTop || nowY > input.viewportBottom) {
      lastOffscreen = { column, nowY, drawnY };
    } else {
      lastOffscreen = null;
    }
  }
  const first = visible[0];
  const labelY =
    first === undefined
      ? input.viewportTop
      : clampNowY({
          nowY: instantToY({
            instantMs: input.nowMs,
            viewedInstantMs: input.viewedInstantMs,
            alignY: input.alignY,
            pxPerMs: first.scale.pxPerMs,
          }),
          viewportTop: input.viewportTop + 16,
          viewportBottom: input.viewportBottom,
        });
  const labelAt =
    first === undefined
      ? null
      : {
          x: 8,
          y: labelY,
        };
  if (lastOffscreen === null) {
    return { points, edgeTick: null, labelAt };
  }
  const inner = Math.max(24, lastOffscreen.column.width - input.columnGap);
  const tickX = lastOffscreen.column.x + inner - 10;
  const direction = lastOffscreen.nowY < input.viewportTop ? "up" : "down";
  return {
    points,
    edgeTick: { x: tickX, y: lastOffscreen.drawnY, direction },
    labelAt,
  };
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
