import type { CameraSnapshot } from "../camera/CameraController.ts";
import { TRACK_HEADER_HEIGHT } from "../camera/CameraController.ts";
import { planAccent } from "../domain/planAccent.ts";
import { DAY_MS, MONTH_MS, WEEK_MS } from "../domain/scale.ts";
import type { Cycle, Plan, Track } from "../domain/types.ts";
import {
  isochroneY,
  screenXFromContentX,
  screenYFromTime,
} from "../projection/screen.ts";
import type { ScaleLayout } from "../projection/types.ts";

export type PaintModel = {
  readonly tracks: readonly Track[];
  readonly plans: ReadonlyMap<string, Plan>;
  readonly cycles: readonly Cycle[];
  readonly layout: ScaleLayout;
};

function tickStepMs(scaleMs: number, pixelsPerMs: number): number {
  const targetPx = 56;
  const raw = targetPx / Math.max(pixelsPerMs, 1e-12);
  if (scaleMs <= DAY_MS) {
    if (raw < 3_600_000) return 3_600_000;
    if (raw < 6 * 3_600_000) return 6 * 3_600_000;
    return DAY_MS;
  }
  if (scaleMs <= WEEK_MS) {
    if (raw < DAY_MS) return DAY_MS;
    return WEEK_MS;
  }
  if (scaleMs <= MONTH_MS) {
    if (raw < WEEK_MS) return WEEK_MS;
    return MONTH_MS;
  }
  if (raw < MONTH_MS) return MONTH_MS;
  return 3 * MONTH_MS;
}

function formatTick(timeMs: number, stepMs: number): string {
  const date = new Date(timeMs);
  if (stepMs < DAY_MS) {
    return date.toLocaleTimeString("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
    });
  }
  if (stepMs < WEEK_MS) {
    return date.toLocaleDateString("en-GB", {
      weekday: "short",
      day: "numeric",
    });
  }
  if (stepMs < MONTH_MS) {
    return date.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  }
  return date.toLocaleDateString("en-GB", { month: "short", year: "2-digit" });
}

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
): void {
  const { viewport, layout } = {
    viewport: camera.viewport,
    layout: model.layout,
  };
  context.clearRect(0, 0, viewport.width, viewport.height);
  context.fillStyle = "#F7F4EC";
  context.fillRect(0, 0, viewport.width, viewport.height);

  for (const track of model.tracks) {
    const band = layout.bands.find((entry) => entry.trackId === track.id);
    if (band === undefined) {
      continue;
    }
    const plan = model.plans.get(track.planId);
    const accent =
      plan === undefined ? planAccent("slate") : planAccent(plan.accent);
    const left = screenXFromContentX(
      band.contentLeft,
      camera,
      layout,
      viewport,
    );
    const right = screenXFromContentX(
      band.contentRight,
      camera,
      layout,
      viewport,
    );
    context.fillStyle = `${accent.solid}1F`;
    context.fillRect(left, TRACK_HEADER_HEIGHT, right - left, viewport.height);

    const pixelsPerMs = (camera.zt * camera.s0) / band.scale;
    const step = tickStepMs(band.scale, pixelsPerMs);
    const topTime =
      camera.t0 +
      ((TRACK_HEADER_HEIGHT - viewport.centerY) * band.scale) /
        (camera.zt * camera.s0);
    const bottomTime =
      camera.t0 +
      ((viewport.height - viewport.centerY) * band.scale) /
        (camera.zt * camera.s0);
    const start = Math.floor(Math.min(topTime, bottomTime) / step) * step;
    const end = Math.max(topTime, bottomTime);
    context.fillStyle = "rgba(24, 32, 34, 0.48)";
    context.font = "11px Inter, sans-serif";
    for (let time = start; time <= end + step; time += step) {
      const y = screenYFromTime(time, band.scale, camera, viewport);
      if (y < TRACK_HEADER_HEIGHT || y > viewport.height) {
        continue;
      }
      context.strokeStyle = "rgba(24, 32, 34, 0.06)";
      context.lineWidth = 1;
      context.beginPath();
      context.moveTo(left, y);
      context.lineTo(right, y);
      context.stroke();
      if (right - left >= 72) {
        context.fillText(formatTick(time, step), left + 6, y - 4);
      }
    }
  }

  if (Math.abs(camera.t0 - camera.nowMs) > 1_000) {
    drawIsochrone(
      context,
      camera,
      layout,
      camera.t0,
      "rgba(24, 32, 34, 0.18)",
      1,
    );
  }
  drawIsochrone(context, camera, layout, camera.nowMs, "#F5A623", 2);
}

export function cycleScreenRect(
  cycle: Cycle,
  track: Track,
  camera: CameraSnapshot,
  layout: ScaleLayout,
): { left: number; top: number; width: number; height: number } | null {
  const band = layout.bands.find((entry) => entry.trackId === track.id);
  if (band === undefined) {
    return null;
  }
  const left =
    screenXFromContentX(band.contentLeft, camera, layout, camera.viewport) + 8;
  const right =
    screenXFromContentX(band.contentRight, camera, layout, camera.viewport) - 8;
  const top = screenYFromTime(
    cycle.startMs,
    band.scale,
    camera,
    camera.viewport,
  );
  const bottom = screenYFromTime(
    cycle.endMs,
    band.scale,
    camera,
    camera.viewport,
  );
  const width = right - left;
  const height = Math.max(18, bottom - top);
  if (width < 24) {
    return null;
  }
  return { left, top, width, height };
}
