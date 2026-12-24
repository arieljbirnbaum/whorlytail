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

/** Visible sliver of the coarser/finer neighbour on each side of the focused track. */
export const MOBILE_TRACK_PEEK_PX = 28;

/** Reserved strip above calendar wells for mobile scale peeks and the pager. */
export const MOBILE_SCALE_CHROME_HEIGHT_PX = 22;

export const TIME_ZOOM_MIN = 0.4;
export const TIME_ZOOM_MAX = 4;
export const SCALE_ZOOM_MIN = 1;
export const SCALE_ZOOM_MAX = 3.2;
export const DEFAULT_TIME_ZOOM = 1;
export const DEFAULT_SCALE_ZOOM = 1;

/** Viewport width at or below which Plan uses the narrow calendar layout. */
export const CALENDAR_NARROW_VIEWPORT_PX = 640;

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

/** Integer track index for the mobile focused column, coarser on even counts. */
export function defaultMobileScaleFocus(trackCount: number): number {
  if (trackCount <= 1) return 0;
  return Math.floor((trackCount - 1) / 2);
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

export function calendarInnerWidth(input: {
  readonly viewportWidth: number;
  readonly padLeft: number;
  readonly padRight: number;
}): number {
  return Math.max(1, input.viewportWidth - input.padLeft - input.padRight);
}

export function isMobileCalendarViewport(viewportWidth: number): boolean {
  return viewportWidth <= CALENDAR_NARROW_VIEWPORT_PX;
}

export function calendarFocusCenterX(input: {
  readonly viewportWidth: number;
  readonly padLeft: number;
  readonly padRight: number;
}): number {
  if (!isMobileCalendarViewport(input.viewportWidth)) {
    return input.viewportWidth / 2;
  }
  const inner = calendarInnerWidth({
    viewportWidth: input.viewportWidth,
    padLeft: input.padLeft,
    padRight: input.padRight,
  });
  return input.padLeft + inner / 2;
}

export function calendarMinColumnWidth(input: {
  readonly viewportWidth: number;
  readonly padLeft: number;
  readonly padRight: number;
  readonly trackCount: number;
}): number {
  if (!isMobileCalendarViewport(input.viewportWidth) || input.trackCount <= 1) {
    return TRACK_MIN_WIDTH_PX;
  }
  const inner = calendarInnerWidth({
    viewportWidth: input.viewportWidth,
    padLeft: input.padLeft,
    padRight: input.padRight,
  });
  const focused = inner - MOBILE_TRACK_PEEK_PX * 2;
  return Math.max(TRACK_MIN_WIDTH_PX, focused);
}

export function columnWidths(input: {
  readonly trackCount: number;
  readonly viewportWidth: number;
  readonly padLeft: number;
  readonly padRight: number;
  readonly minColumnWidth: number;
  readonly compressedMinWidth: number;
  readonly scaleZoom: number;
  readonly scaleFocus: number;
}): readonly number[] {
  const count = input.trackCount;
  if (count === 0) return [];
  const inner = calendarInnerWidth({
    viewportWidth: input.viewportWidth,
    padLeft: input.padLeft,
    padRight: input.padRight,
  });
  const scaleZoom = clampScaleZoom(input.scaleZoom);
  if (scaleZoom <= SCALE_ZOOM_MIN) {
    const innermost = count - 1;
    const ratio = 0.78;
    const weights: number[] = [];
    let weightSum = 0;
    for (let index = 0; index < count; index += 1) {
      const distance = innermost - index;
      const weight = ratio ** distance;
      weights.push(weight);
      weightSum += weight;
    }
    const widths: number[] = [];
    for (const weight of weights) {
      const raw = (inner * weight) / weightSum;
      widths.push(Math.max(input.minColumnWidth, raw));
    }
    return widths;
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
  readonly padLeft: number;
  readonly padRight: number;
  readonly minColumnWidth: number;
  readonly compressedMinWidth: number;
  readonly trackOriginX: number;
  readonly scaleZoom: number;
  readonly scaleFocus: number;
}): readonly TrackColumnLayout[] {
  const widths = columnWidths({
    trackCount: input.scales.length,
    viewportWidth: input.viewportWidth,
    padLeft: input.padLeft,
    padRight: input.padRight,
    minColumnWidth: input.minColumnWidth,
    compressedMinWidth: input.compressedMinWidth,
    scaleZoom: input.scaleZoom,
    scaleFocus: input.scaleFocus,
  });
  const layouts: TrackColumnLayout[] = [];
  let cursor = input.padLeft - input.trackOriginX;
  const contentRight = input.viewportWidth - input.padRight;
  for (const [index, scale] of input.scales.entries()) {
    const width = widths[index];
    if (width === undefined) continue;
    const x = cursor;
    const right = x + width;
    const visible = right > input.padLeft && x < contentRight;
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
  readonly padLeft: number;
  readonly padRight: number;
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
  readonly padLeft: number;
  readonly padRight: number;
  readonly minColumnWidth: number;
  readonly compressedMinWidth: number;
  readonly scaleZoom: number;
  readonly scaleFocus: number;
}): number {
  if (input.trackCount <= 0) return 0;
  const inner = calendarInnerWidth({
    viewportWidth: input.viewportWidth,
    padLeft: input.padLeft,
    padRight: input.padRight,
  });
  const total = trackStripWidth({
    trackCount: input.trackCount,
    viewportWidth: input.viewportWidth,
    padLeft: input.padLeft,
    padRight: input.padRight,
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
  readonly padLeft: number;
  readonly padRight: number;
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
  const focusCenter = calendarFocusCenterX({
    viewportWidth: input.viewportWidth,
    padLeft: input.padLeft,
    padRight: input.padRight,
  });
  return focusMid - focusCenter;
}

export type CalendarTrackLayout = {
  readonly tracks: readonly WireTrackRow[];
  readonly camera: CalendarCamera;
  readonly scales: readonly TrackScale[];
  readonly columns: readonly TrackColumnLayout[];
};

export function layoutCalendarTracks(input: {
  readonly tracks: readonly WireTrackRow[];
  readonly camera: CalendarCamera;
  readonly viewportWidth: number;
  readonly padLeft: number;
  readonly padRight: number;
  readonly minColumnWidth: number;
  readonly compressedMinWidth: number;
}): CalendarTrackLayout {
  const tracks = tracksForCalendar(input.tracks);
  const camera: CalendarCamera = {
    viewedInstantMs: input.camera.viewedInstantMs,
    trackOriginX: clampTrackOriginX({
      trackOriginX: input.camera.trackOriginX,
      trackCount: tracks.length,
      viewportWidth: input.viewportWidth,
      padLeft: input.padLeft,
      padRight: input.padRight,
      minColumnWidth: input.minColumnWidth,
      compressedMinWidth: input.compressedMinWidth,
      scaleZoom: input.camera.scaleZoom,
      scaleFocus: input.camera.scaleFocus,
    }),
    timeZoom: input.camera.timeZoom,
    scaleZoom: input.camera.scaleZoom,
    scaleFocus: clampScaleFocus({
      scaleFocus: input.camera.scaleFocus,
      trackCount: tracks.length,
    }),
  };
  const scales = scalesForTracks({
    tracks,
    rhythmHeightPx: rhythmHeightPx(camera.timeZoom),
  });
  const columns = layoutTrackColumns({
    scales,
    viewportWidth: input.viewportWidth,
    padLeft: input.padLeft,
    padRight: input.padRight,
    minColumnWidth: input.minColumnWidth,
    compressedMinWidth: input.compressedMinWidth,
    trackOriginX: camera.trackOriginX,
    scaleZoom: camera.scaleZoom,
    scaleFocus: camera.scaleFocus,
  });
  return { tracks, camera, scales, columns };
}

export function panCalendarHorizontally(input: {
  readonly camera: CalendarCamera;
  readonly tracks: readonly WireTrackRow[];
  readonly viewportWidth: number;
  readonly deltaXPx: number;
  readonly padLeft: number;
  readonly padRight: number;
  readonly minColumnWidth: number;
  readonly compressedMinWidth: number;
}): CalendarCamera {
  const layout = layoutCalendarTracks({
    tracks: input.tracks,
    camera: input.camera,
    viewportWidth: input.viewportWidth,
    padLeft: input.padLeft,
    padRight: input.padRight,
    minColumnWidth: input.minColumnWidth,
    compressedMinWidth: input.compressedMinWidth,
  });
  const inner = calendarInnerWidth({
    viewportWidth: input.viewportWidth,
    padLeft: input.padLeft,
    padRight: input.padRight,
  });
  const strip = trackStripWidth({
    trackCount: layout.tracks.length,
    viewportWidth: input.viewportWidth,
    padLeft: input.padLeft,
    padRight: input.padRight,
    minColumnWidth: input.minColumnWidth,
    compressedMinWidth: input.compressedMinWidth,
    scaleZoom: layout.camera.scaleZoom,
    scaleFocus: layout.camera.scaleFocus,
  });
  const overflow = Math.max(0, strip - inner);
  const originBefore = layout.camera.trackOriginX;
  const originAfter = clampTrackOriginX({
    trackOriginX: originBefore + input.deltaXPx,
    trackCount: layout.tracks.length,
    viewportWidth: input.viewportWidth,
    padLeft: input.padLeft,
    padRight: input.padRight,
    minColumnWidth: input.minColumnWidth,
    compressedMinWidth: input.compressedMinWidth,
    scaleZoom: layout.camera.scaleZoom,
    scaleFocus: layout.camera.scaleFocus,
  });
  const originConsumed = originAfter - originBefore;
  const leftover = input.deltaXPx - originConsumed;
  let camera: CalendarCamera = {
    viewedInstantMs: layout.camera.viewedInstantMs,
    trackOriginX: originAfter,
    timeZoom: layout.camera.timeZoom,
    scaleZoom: layout.camera.scaleZoom,
    scaleFocus: layout.camera.scaleFocus,
  };
  if (Math.abs(leftover) < 0.001) return camera;
  const typicalWidth = Math.max(1, inner / Math.max(1, layout.tracks.length));
  const focusWeight =
    overflow <= 0.5 ? 1 : Math.min(1, overflow / typicalWidth);
  camera = panScaleFocus({
    camera,
    deltaFocus: (leftover * focusWeight) / typicalWidth,
    trackCount: layout.tracks.length,
  });
  const unshifted = layoutTrackColumns({
    scales: layout.scales,
    viewportWidth: input.viewportWidth,
    padLeft: input.padLeft,
    padRight: input.padRight,
    minColumnWidth: input.minColumnWidth,
    compressedMinWidth: input.compressedMinWidth,
    trackOriginX: 0,
    scaleZoom: camera.scaleZoom,
    scaleFocus: camera.scaleFocus,
  });
  const origin = originToCenterFocus({
    viewportWidth: input.viewportWidth,
    padLeft: input.padLeft,
    padRight: input.padRight,
    columns: unshifted,
    scaleFocus: camera.scaleFocus,
  });
  return {
    viewedInstantMs: camera.viewedInstantMs,
    trackOriginX: clampTrackOriginX({
      trackOriginX: origin,
      trackCount: layout.tracks.length,
      viewportWidth: input.viewportWidth,
      padLeft: input.padLeft,
      padRight: input.padRight,
      minColumnWidth: input.minColumnWidth,
      compressedMinWidth: input.compressedMinWidth,
      scaleZoom: camera.scaleZoom,
      scaleFocus: camera.scaleFocus,
    }),
    timeZoom: camera.timeZoom,
    scaleZoom: camera.scaleZoom,
    scaleFocus: camera.scaleFocus,
  };
}

export function snapCameraToNearestTrack(input: {
  readonly camera: CalendarCamera;
  readonly tracks: readonly WireTrackRow[];
  readonly viewportWidth: number;
  readonly padLeft: number;
  readonly padRight: number;
  readonly minColumnWidth: number;
  readonly compressedMinWidth: number;
}): CalendarCamera {
  const layout = layoutCalendarTracks({
    tracks: input.tracks,
    camera: input.camera,
    viewportWidth: input.viewportWidth,
    padLeft: input.padLeft,
    padRight: input.padRight,
    minColumnWidth: input.minColumnWidth,
    compressedMinWidth: input.compressedMinWidth,
  });
  const index = centeredTrackIndex({
    columns: layout.columns,
    viewportWidth: input.viewportWidth,
    padLeft: input.padLeft,
    padRight: input.padRight,
  });
  return recenterScaleFocus({
    camera: {
      viewedInstantMs: layout.camera.viewedInstantMs,
      trackOriginX: layout.camera.trackOriginX,
      timeZoom: layout.camera.timeZoom,
      scaleZoom: layout.camera.scaleZoom,
      scaleFocus: index,
    },
    tracks: input.tracks,
    viewportWidth: input.viewportWidth,
    padLeft: input.padLeft,
    padRight: input.padRight,
    minColumnWidth: input.minColumnWidth,
    compressedMinWidth: input.compressedMinWidth,
  });
}

export function recenterScaleFocus(input: {
  readonly camera: CalendarCamera;
  readonly tracks: readonly WireTrackRow[];
  readonly viewportWidth: number;
  readonly padLeft: number;
  readonly padRight: number;
  readonly minColumnWidth: number;
  readonly compressedMinWidth: number;
}): CalendarCamera {
  const layout = layoutCalendarTracks({
    tracks: input.tracks,
    camera: input.camera,
    viewportWidth: input.viewportWidth,
    padLeft: input.padLeft,
    padRight: input.padRight,
    minColumnWidth: input.minColumnWidth,
    compressedMinWidth: input.compressedMinWidth,
  });
  const unshifted = layoutTrackColumns({
    scales: layout.scales,
    viewportWidth: input.viewportWidth,
    padLeft: input.padLeft,
    padRight: input.padRight,
    minColumnWidth: input.minColumnWidth,
    compressedMinWidth: input.compressedMinWidth,
    trackOriginX: 0,
    scaleZoom: layout.camera.scaleZoom,
    scaleFocus: layout.camera.scaleFocus,
  });
  const origin = originToCenterFocus({
    viewportWidth: input.viewportWidth,
    padLeft: input.padLeft,
    padRight: input.padRight,
    columns: unshifted,
    scaleFocus: layout.camera.scaleFocus,
  });
  return {
    viewedInstantMs: layout.camera.viewedInstantMs,
    trackOriginX: clampTrackOriginX({
      trackOriginX: origin,
      trackCount: layout.tracks.length,
      viewportWidth: input.viewportWidth,
      padLeft: input.padLeft,
      padRight: input.padRight,
      minColumnWidth: input.minColumnWidth,
      compressedMinWidth: input.compressedMinWidth,
      scaleZoom: layout.camera.scaleZoom,
      scaleFocus: layout.camera.scaleFocus,
    }),
    timeZoom: layout.camera.timeZoom,
    scaleZoom: layout.camera.scaleZoom,
    scaleFocus: layout.camera.scaleFocus,
  };
}

/** Track nearest the calendar focus center (centered scale for scroll). */
export function centeredTrackIndex(input: {
  readonly columns: readonly TrackColumnLayout[];
  readonly viewportWidth: number;
  readonly padLeft: number;
  readonly padRight: number;
}): number {
  if (input.columns.length === 0) return 0;
  const centerX = calendarFocusCenterX({
    viewportWidth: input.viewportWidth,
    padLeft: input.padLeft,
    padRight: input.padRight,
  });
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
  readonly padLeft: number;
  readonly padRight: number;
  readonly minColumnWidth: number;
  readonly compressedMinWidth: number;
}): CalendarCamera | null {
  const layout = layoutCalendarTracks({
    tracks: input.tracks,
    camera: input.camera,
    viewportWidth: input.viewportWidth,
    padLeft: input.padLeft,
    padRight: input.padRight,
    minColumnWidth: input.minColumnWidth,
    compressedMinWidth: input.compressedMinWidth,
  });
  const found = cycleTrackAndCenter({
    tracks: layout.tracks,
    cycle: input.cycle,
  });
  if (found === null) return null;
  const index = layout.columns.findIndex(
    (column) => column.track === found.track,
  );
  const unshifted = layoutTrackColumns({
    scales: layout.scales,
    viewportWidth: input.viewportWidth,
    padLeft: input.padLeft,
    padRight: input.padRight,
    minColumnWidth: input.minColumnWidth,
    compressedMinWidth: input.compressedMinWidth,
    trackOriginX: 0,
    scaleZoom: layout.camera.scaleZoom,
    scaleFocus: layout.camera.scaleFocus,
  });
  const unshiftedColumn = index < 0 ? undefined : unshifted[index];
  const inner = calendarInnerWidth({
    viewportWidth: input.viewportWidth,
    padLeft: input.padLeft,
    padRight: input.padRight,
  });
  const origin =
    unshiftedColumn === undefined
      ? layout.camera.trackOriginX
      : clampTrackOriginX({
          trackOriginX:
            unshiftedColumn.x -
            input.padLeft -
            Math.max(0, (inner - unshiftedColumn.width) / 2),
          trackCount: layout.tracks.length,
          viewportWidth: input.viewportWidth,
          padLeft: input.padLeft,
          padRight: input.padRight,
          minColumnWidth: input.minColumnWidth,
          compressedMinWidth: input.compressedMinWidth,
          scaleZoom: layout.camera.scaleZoom,
          scaleFocus: layout.camera.scaleFocus,
        });
  return {
    viewedInstantMs: found.instantMs,
    trackOriginX: origin,
    timeZoom: layout.camera.timeZoom,
    scaleZoom: layout.camera.scaleZoom,
    scaleFocus: layout.camera.scaleFocus,
  };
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

/** Remaining cycle-card text width below which labels and chips are skipped. */
export const MIN_CYCLE_LABEL_WIDTH_PX = 24;

export function cycleLabelFrame(input: {
  readonly columnX: number;
  readonly colInner: number;
  readonly padLeft: number;
}): {
  readonly labelX: number;
  readonly innerTextWidth: number;
} {
  const labelX = Math.max(input.columnX + 18, input.padLeft + 8);
  const innerTextWidth = Math.max(
    0,
    input.columnX + input.colInner - 18 - labelX,
  );
  return { labelX, innerTextWidth };
}

export function nowPolyline(input: {
  readonly columns: readonly TrackColumnLayout[];
  readonly nowMs: number;
  readonly viewedInstantMs: number;
  readonly alignY: number;
  readonly viewportTop: number;
  readonly viewportBottom: number;
  readonly columnGap: number;
  readonly viewportWidth: number;
  readonly padRight: number;
  readonly edgeTickTop: number;
}): NowPolyline {
  const visible = input.columns.filter((column) => column.visible);
  if (visible.length === 0) {
    return { points: [], edgeTick: null, labelAt: null };
  }
  const contentRight = input.viewportWidth - input.padRight;
  const points: ScenePoint[] = [];
  let lastOffscreen: {
    readonly column: TrackColumnLayout;
    readonly nowY: number;
    readonly drawnY: number;
  } | null = null;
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
    const right = Math.min(column.x + inner, contentRight);
    points.push({ x: left, y: drawnY });
    points.push({ x: right, y: drawnY });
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
  const tickX = Math.min(
    lastOffscreen.column.x + inner - 10,
    input.viewportWidth - input.padRight - 14,
  );
  const direction = lastOffscreen.nowY < input.viewportTop ? "up" : "down";
  const tickY =
    direction === "up"
      ? Math.max(lastOffscreen.drawnY, input.edgeTickTop)
      : lastOffscreen.drawnY;
  return {
    points,
    edgeTick: { x: tickX, y: tickY, direction },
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
