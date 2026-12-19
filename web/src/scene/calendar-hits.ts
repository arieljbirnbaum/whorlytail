import type { WireTrackRow } from "../domain/tracks.ts";
import {
  COLUMN_GAP,
  calendarPadLeft,
  PAD_X,
  PAD_Y,
} from "./board-paint-helpers.ts";
import {
  type CalendarCamera,
  calendarMinColumnWidth,
  cycleBoundsMs,
  instantToY,
  isMobileCalendarViewport,
  layoutCalendarTracks,
  MOBILE_SCALE_CHROME_HEIGHT_PX,
  TRACK_COMPRESSED_MIN_WIDTH_PX,
  type TrackColumnLayout,
  yToInstant,
} from "./projection.ts";

export const CYCLE_EDGE_HIT_PX = 10;

export type CycleHit = {
  readonly cycle: string;
  readonly track: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly startMs: number;
  readonly endMs: number;
  readonly ended: boolean;
  readonly labelY: number;
};

export type TrackSpanHit = {
  readonly track: string;
  readonly trackIndex: number;
  readonly column: TrackColumnLayout;
  readonly instantMs: number;
};

export type CalendarHitLayout = {
  readonly camera: CalendarCamera;
  readonly tracks: readonly WireTrackRow[];
  readonly columns: readonly TrackColumnLayout[];
  readonly cycleHits: readonly CycleHit[];
  readonly alignY: number;
  readonly calendarTop: number;
  readonly calendarHeight: number;
  readonly viewportTop: number;
  readonly viewportBottom: number;
};

export function layoutCalendarHits(input: {
  readonly tracks: readonly WireTrackRow[];
  readonly camera: CalendarCamera;
  readonly width: number;
  readonly calendarTop: number;
  readonly calendarHeight: number;
  readonly nowMs: number;
}): CalendarHitLayout {
  const padLeft = calendarPadLeft(input.width);
  const minColumnWidth = calendarMinColumnWidth({
    viewportWidth: input.width,
    padLeft,
    padRight: PAD_X,
    trackCount: input.tracks.length,
  });
  const layout = layoutCalendarTracks({
    tracks: input.tracks,
    camera: input.camera,
    viewportWidth: input.width,
    padLeft,
    padRight: PAD_X,
    minColumnWidth,
    compressedMinWidth: TRACK_COMPRESSED_MIN_WIDTH_PX,
  });
  const alignY = input.calendarTop + input.calendarHeight / 2;
  const mobileChrome =
    isMobileCalendarViewport(input.width) && layout.tracks.length > 1
      ? MOBILE_SCALE_CHROME_HEIGHT_PX
      : 0;
  const viewportTop = input.calendarTop + PAD_Y + mobileChrome;
  const viewportBottom = input.calendarTop + input.calendarHeight - PAD_Y;
  const calendarBottom = input.calendarTop + input.calendarHeight;
  const cycleHits: CycleHit[] = [];
  for (const [index, track] of layout.tracks.entries()) {
    const column = layout.columns[index];
    if (column === undefined || !column.visible) continue;
    const colInner = Math.max(24, column.width - COLUMN_GAP);
    for (const cycle of track.cycles) {
      const bounds = cycleBoundsMs(cycle);
      if (bounds === null) continue;
      const y0 = instantToY({
        instantMs: bounds.startMs,
        viewedInstantMs: layout.camera.viewedInstantMs,
        alignY,
        pxPerMs: column.scale.pxPerMs,
      });
      const y1 = instantToY({
        instantMs: bounds.endMs,
        viewedInstantMs: layout.camera.viewedInstantMs,
        alignY,
        pxPerMs: column.scale.pxPerMs,
      });
      const top = Math.min(y0, y1);
      const height = Math.max(14, Math.abs(y1 - y0));
      const cellLeft = column.x + 10;
      const cellRight = column.x + colInner - 10;
      const hitLeft = Math.max(cellLeft, padLeft);
      const hitRight = Math.min(cellRight, input.width - PAD_X);
      const hitTop = Math.max(top, input.calendarTop);
      const hitBottom = Math.min(top + height, calendarBottom);
      if (hitRight <= hitLeft || hitBottom <= hitTop) continue;
      const labelY = Math.max(
        top + 10,
        Math.min(viewportTop + 36, top + height - 18),
      );
      cycleHits.push({
        cycle: cycle.cycle,
        track: track.track,
        x: hitLeft,
        y: hitTop,
        width: hitRight - hitLeft,
        height: hitBottom - hitTop,
        startMs: bounds.startMs,
        endMs: bounds.endMs,
        ended: bounds.endMs <= input.nowMs,
        labelY,
      });
    }
  }
  return {
    camera: layout.camera,
    tracks: layout.tracks,
    columns: layout.columns,
    cycleHits,
    alignY,
    calendarTop: input.calendarTop,
    calendarHeight: input.calendarHeight,
    viewportTop,
    viewportBottom,
  };
}

export function cycleHitAt(
  hits: readonly CycleHit[],
  x: number,
  y: number,
): CycleHit | null {
  for (let index = hits.length - 1; index >= 0; index -= 1) {
    const hit = hits[index];
    if (hit === undefined) continue;
    if (
      x >= hit.x &&
      x <= hit.x + hit.width &&
      y >= hit.y &&
      y <= hit.y + hit.height
    ) {
      return hit;
    }
  }
  return null;
}

export function cycleEdgeAt(hit: CycleHit, y: number): "start" | "end" | null {
  if (y <= hit.y + CYCLE_EDGE_HIT_PX) return "start";
  if (y >= hit.y + hit.height - CYCLE_EDGE_HIT_PX) return "end";
  return null;
}

export function trackSpanAt(input: {
  readonly layout: CalendarHitLayout;
  readonly x: number;
  readonly y: number;
}): TrackSpanHit | null {
  if (
    input.y < input.layout.calendarTop ||
    input.y > input.layout.calendarTop + input.layout.calendarHeight
  ) {
    return null;
  }
  for (const [index, column] of input.layout.columns.entries()) {
    if (!column.visible) continue;
    const inner = Math.max(24, column.width - COLUMN_GAP);
    if (input.x < column.x || input.x >= column.x + inner) continue;
    return {
      track: column.track,
      trackIndex: index,
      column,
      instantMs: yToInstant({
        y: input.y,
        viewedInstantMs: input.layout.camera.viewedInstantMs,
        alignY: input.layout.alignY,
        pxPerMs: column.scale.pxPerMs,
      }),
    };
  }
  return null;
}

export function occupantHitAt(input: {
  readonly hit: CycleHit;
  readonly x: number;
  readonly y: number;
  readonly occupantCount: number;
}): boolean {
  if (input.occupantCount === 0) return false;
  const firstLine = input.hit.labelY + 22;
  return input.y >= firstLine && input.y <= input.hit.y + input.hit.height - 8;
}
