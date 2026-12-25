import type { CameraSnapshot } from "../camera/CameraController.ts";
import { TRACK_HEADER_HEIGHT } from "../camera/CameraController.ts";
import type { PlanAccentId } from "../domain/planAccent.ts";
import { instantMs } from "../domain/time.ts";
import type {
  CycleMembership,
  CycleRow,
  TrackLayout,
} from "../domain/types.ts";
import { bandForTrack } from "../projection/layout.ts";
import {
  cameraScale,
  isochroneY,
  screenXFromContentX,
  screenYFromTime,
} from "../projection/screen.ts";
import type { ScaleLayout } from "../projection/types.ts";
import type { CalendarColors } from "./colors.ts";
import { formatTick, nextTick, startOfTick, tickKind } from "./ticks.ts";

export type PaintModel = {
  readonly tracks: readonly TrackLayout[];
  readonly accentsByPlan: ReadonlyMap<string, PlanAccentId>;
  readonly layout: ScaleLayout;
};

function drawIsochrone(
  context: CanvasRenderingContext2D,
  camera: CameraSnapshot,
  layout: ScaleLayout,
  timeMs: number,
  color: string,
  width: number,
): void {
  const viewport = camera.viewport;
  context.beginPath();
  const samples = Math.max(24, Math.ceil(viewport.width / 8));
  for (let index = 0; index <= samples; index += 1) {
    const x = (viewport.width * index) / samples;
    const y = isochroneY(x, timeMs, camera, layout, viewport);
    if (index === 0) {
      context.moveTo(x, y);
    } else {
      context.lineTo(x, y);
    }
  }
  context.strokeStyle = color;
  context.lineWidth = width;
  context.stroke();
}

export function paintCalendar(
  context: CanvasRenderingContext2D,
  camera: CameraSnapshot,
  model: PaintModel,
  colors: CalendarColors,
): void {
  const viewport = camera.viewport;
  const layout = model.layout;
  const s0 = cameraScale(layout, camera);
  context.clearRect(0, 0, viewport.width, viewport.height);
  context.fillStyle = colors.canvas;
  context.fillRect(0, 0, viewport.width, viewport.height);

  for (const track of model.tracks) {
    const band = bandForTrack(layout, track.track);
    const accent = model.accentsByPlan.get(track.plan);
    const vapor =
      accent === undefined
        ? colors.planVapor.get("slate")
        : colors.planVapor.get(accent);
    if (vapor === undefined) {
      throw new Error("Missing plan vapor color");
    }
    const left = screenXFromContentX(band.contentLeft, camera, viewport);
    const right = screenXFromContentX(band.contentRight, camera, viewport);
    context.fillStyle = vapor;
    context.fillRect(left, TRACK_HEADER_HEIGHT, right - left, viewport.height);

    const pixelsPerMs = (camera.zt * s0) / band.scale;
    const kind = tickKind(band.scale, pixelsPerMs);
    const topTime =
      camera.t0 +
      ((TRACK_HEADER_HEIGHT - viewport.centerY) * band.scale) /
        (camera.zt * s0);
    const bottomTime =
      camera.t0 +
      ((viewport.height - viewport.centerY) * band.scale) / (camera.zt * s0);
    const rangeStart = Math.min(topTime, bottomTime);
    const rangeEnd = Math.max(topTime, bottomTime);
    context.fillStyle = colors.inkSubtle;
    context.font = "11px Inter, sans-serif";
    let time = startOfTick(rangeStart, kind);
    while (time <= rangeEnd) {
      const y = screenYFromTime(time, band.scale, camera, layout, viewport);
      if (y >= TRACK_HEADER_HEIGHT && y <= viewport.height) {
        context.strokeStyle = colors.gridline;
        context.lineWidth = 1;
        context.beginPath();
        context.moveTo(left, y);
        context.lineTo(right, y);
        context.stroke();
        if (right - left >= 72) {
          context.fillText(formatTick(time, kind), left + 6, y - 4);
        }
      }
      const following = nextTick(time, kind);
      if (following <= time) {
        break;
      }
      time = following;
    }
  }

  if (Math.abs(camera.t0 - camera.nowMs) > 1_000) {
    drawIsochrone(
      context,
      camera,
      layout,
      camera.t0,
      colors.viewedIsochrone,
      1,
    );
  }
  drawIsochrone(context, camera, layout, camera.nowMs, colors.spark, 2);
}

export function cycleScreenRect(
  cycle: CycleRow,
  membership: CycleMembership,
  camera: CameraSnapshot,
  layout: ScaleLayout,
): { left: number; top: number; width: number; height: number } | null {
  const band = bandForTrack(layout, membership.track);
  const left =
    screenXFromContentX(band.contentLeft, camera, camera.viewport) + 8;
  const right =
    screenXFromContentX(band.contentRight, camera, camera.viewport) - 8;
  const top = screenYFromTime(
    instantMs(cycle.interval.startTime),
    band.scale,
    camera,
    layout,
    camera.viewport,
  );
  const bottom = screenYFromTime(
    instantMs(cycle.interval.endTime),
    band.scale,
    camera,
    layout,
    camera.viewport,
  );
  const width = right - left;
  const height = Math.max(18, bottom - top);
  if (width < 24) {
    return null;
  }
  return { left, top, width, height };
}
