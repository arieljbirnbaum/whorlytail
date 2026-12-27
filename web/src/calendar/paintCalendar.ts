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
  TICK_NOTCH_PX,
  TICK_PILL_HEIGHT_PX,
} from "./rail.ts";
import { calendarTicks } from "./ticks.ts";

const RAIL_FONT = "600 11px Inter, sans-serif";
const TICK_PILL_PADDING_PX = 4;
const TICK_PILL_RADIUS_PX = 3;
const MIN_CARD_HEIGHT_PX = 18;
/** Back-to-back cycles each give up 1px at the edge they share. */
const CARD_SEAM_PX = 1;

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

type LabelRun = {
  readonly text: string;
  readonly width: number;
  readonly advance: number;
};

/** Canvas 2D has no `tabular-nums`, so each digit gets the same advance. */
function tabularRuns(
  context: CanvasRenderingContext2D,
  label: string,
): readonly LabelRun[] {
  const digitAdvance = context.measureText("0").width;
  return (label.match(/\d|\D+/g) ?? []).map((text) => {
    const width = context.measureText(text).width;
    return { text, width, advance: /\d/.test(text) ? digitAdvance : width };
  });
}

/** `right` and `y` are pixel centers, which keeps the 1px border sharp. */
function paintTickPill(
  context: CanvasRenderingContext2D,
  label: string,
  right: number,
  y: number,
  colors: CalendarColors,
): void {
  const runs = tabularRuns(context, label);
  const labelWidth = runs.reduce((total, run) => total + run.advance, 0);
  const width = Math.ceil(labelWidth) + 2 * TICK_PILL_PADDING_PX + 1;
  const height = TICK_PILL_HEIGHT_PX - 1;
  context.beginPath();
  context.roundRect(
    right - width,
    y - height / 2,
    width,
    height,
    TICK_PILL_RADIUS_PX,
  );
  context.fillStyle = colors.tickPillSurface;
  context.fill();
  context.strokeStyle = colors.tickPillBorder;
  context.stroke();

  context.fillStyle = colors.tickPillInk;
  let x = right - (width - labelWidth) / 2 - labelWidth;
  for (const run of runs) {
    context.fillText(run.text, x + (run.advance - run.width) / 2, y);
    x += run.advance;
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

  const laneLeft = left + railWidth(viewport);
  const hairlineX = crisp(laneLeft);
  context.lineWidth = 1;
  context.strokeStyle = colors.railLine;
  strokeSegment(
    context,
    hairlineX,
    TRACK_HEADER_HEIGHT,
    hairlineX,
    viewport.height,
  );

  const ticks = calendarTicks(
    timeFromScreenY(TRACK_HEADER_HEIGHT, band.scale, camera, viewport),
    timeFromScreenY(viewport.height, band.scale, camera, viewport),
    band.scale,
    pixelsPerMs(band.scale, camera),
  );
  for (const tick of ticks) {
    const y = screenYFromTime(tick.time, band.scale, camera, viewport);
    if (y < TRACK_HEADER_HEIGHT) {
      continue;
    }
    const lineY = crisp(y);
    const pillRight = hairlineX - TICK_NOTCH_PX;
    context.strokeStyle = colors.gridline;
    strokeSegment(context, laneLeft, lineY, right, lineY);
    context.strokeStyle = colors.railLine;
    strokeSegment(context, pillRight, lineY, hairlineX, lineY);
    paintTickPill(context, tick.label, pillRight, lineY, colors);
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
    railWidth(viewport) +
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
  const height = Math.max(MIN_CARD_HEIGHT_PX, bottom - top - 2 * CARD_SEAM_PX);
  if (width < 24) {
    return null;
  }
  return { left, top: top + CARD_SEAM_PX, width, height };
}
