import type { CameraSnapshot } from "../camera/CameraController.ts";
import { TRACK_HEADER_HEIGHT } from "../camera/CameraController.ts";
import { instantMs } from "../domain/time.ts";
import type { CycleMembership, CycleRow } from "../domain/types.ts";
import { bandForTrack } from "../projection/layout.ts";
import {
  isochronePolyline,
  pixelsPerMs,
  screenXFromContentX,
  screenYFromTime,
  timeFromScreenY,
} from "../projection/screen.ts";
import type { ScaleLayout, TrackBand } from "../projection/types.ts";
import type { CalendarColors } from "./colors.ts";
import {
  CARD_INSET_PX,
  railWidth,
  TICK_LABEL_GAP_PX,
  TICK_NOTCH_PX,
} from "./rail.ts";
import { formatTick, nextTick, startOfTick, tickKind } from "./ticks.ts";

const RAIL_FONT = "10px Inter, sans-serif";
const RAIL_INK_ALPHA = 0.65;
const HAIRLINE_ALPHA = 0.5;

function crisp(position: number): number {
  return Math.round(position) + 0.5;
}

function strokeSegment(
  context: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): void {
  context.beginPath();
  context.moveTo(x1, y1);
  context.lineTo(x2, y2);
  context.stroke();
}

/** Canvas 2D has no `tabular-nums`, so each digit gets the same advance. */
function fillTabularRight(
  context: CanvasRenderingContext2D,
  label: string,
  right: number,
  y: number,
): void {
  const digitAdvance = context.measureText("0").width;
  let x = right;
  for (const run of (label.match(/\d|\D+/g) ?? []).reverse()) {
    const width = context.measureText(run).width;
    const advance = /\d/.test(run) ? digitAdvance : width;
    x -= advance;
    context.fillText(run, x + (advance - width) / 2, y);
  }
}

function paintTrack(
  context: CanvasRenderingContext2D,
  camera: CameraSnapshot,
  band: TrackBand,
  colors: CalendarColors,
): void {
  const viewport = camera.viewport;
  const left = screenXFromContentX(band.contentLeft, camera, viewport);
  const right = screenXFromContentX(band.contentRight, camera, viewport);
  if (right < 0 || left > viewport.width) {
    return;
  }
  context.fillStyle = colors.track;
  context.fillRect(left, TRACK_HEADER_HEIGHT, right - left, viewport.height);

  const rail = railWidth(band, viewport);
  const laneLeft = left + rail;
  const hairlineX = crisp(laneLeft);
  context.lineWidth = 1;
  if (rail > 0) {
    context.strokeStyle = colors.railLine;
    context.globalAlpha = HAIRLINE_ALPHA;
    strokeSegment(
      context,
      hairlineX,
      TRACK_HEADER_HEIGHT,
      hairlineX,
      viewport.height,
    );
    context.globalAlpha = 1;
  }

  const kind = tickKind(band.scale, pixelsPerMs(band.scale, camera));
  const rangeStart = timeFromScreenY(
    TRACK_HEADER_HEIGHT,
    band.scale,
    camera,
    viewport,
  );
  const rangeEnd = timeFromScreenY(
    viewport.height,
    band.scale,
    camera,
    viewport,
  );
  let time = startOfTick(rangeStart, kind);
  while (time <= rangeEnd) {
    const y = screenYFromTime(time, band.scale, camera, viewport);
    if (y >= TRACK_HEADER_HEIGHT) {
      const lineY = crisp(y);
      context.strokeStyle = colors.gridline;
      strokeSegment(context, laneLeft, lineY, right, lineY);
      if (rail > 0) {
        context.strokeStyle = colors.railLine;
        strokeSegment(
          context,
          hairlineX - TICK_NOTCH_PX,
          lineY,
          hairlineX,
          lineY,
        );
        context.fillStyle = colors.railInk;
        context.globalAlpha = RAIL_INK_ALPHA;
        fillTabularRight(
          context,
          formatTick(time, kind),
          hairlineX - TICK_LABEL_GAP_PX,
          lineY,
        );
        context.globalAlpha = 1;
      }
    }
    const following = nextTick(time, kind);
    if (following <= time) {
      break;
    }
    time = following;
  }
}

function strokeViewedIsochrone(
  context: CanvasRenderingContext2D,
  camera: CameraSnapshot,
  layout: ScaleLayout,
  color: string,
): void {
  context.beginPath();
  for (const point of isochronePolyline(
    camera.t0,
    camera,
    layout,
    camera.viewport,
  )) {
    context.lineTo(point.x, point.y);
  }
  context.strokeStyle = color;
  context.lineWidth = 1;
  context.stroke();
}

export function paintCalendar(
  context: CanvasRenderingContext2D,
  camera: CameraSnapshot,
  layout: ScaleLayout,
  colors: CalendarColors,
): void {
  const viewport = camera.viewport;
  context.fillStyle = colors.gutter;
  context.fillRect(0, 0, viewport.width, viewport.height);
  context.font = RAIL_FONT;
  context.textBaseline = "middle";
  for (const band of layout.bands) {
    paintTrack(context, camera, band, colors);
  }
  if (Math.abs(camera.t0 - camera.nowMs) > 1_000) {
    strokeViewedIsochrone(context, camera, layout, colors.viewedIsochrone);
  }
}

export function cycleScreenRect(
  cycle: CycleRow,
  membership: CycleMembership,
  camera: CameraSnapshot,
  layout: ScaleLayout,
): { left: number; top: number; width: number; height: number } | null {
  const viewport = camera.viewport;
  const band = bandForTrack(layout, membership.track);
  const left =
    screenXFromContentX(band.contentLeft, camera, viewport) +
    railWidth(band, viewport) +
    CARD_INSET_PX;
  const right =
    screenXFromContentX(band.contentRight, camera, viewport) - CARD_INSET_PX;
  const top = screenYFromTime(
    instantMs(cycle.interval.startTime),
    band.scale,
    camera,
    viewport,
  );
  const bottom = screenYFromTime(
    instantMs(cycle.interval.endTime),
    band.scale,
    camera,
    viewport,
  );
  const width = right - left;
  const height = Math.max(18, bottom - top);
  if (width < 24) {
    return null;
  }
  return { left, top, width, height };
}
