import type { CameraController } from "../camera/CameraController.ts";
import { TRACK_HEADER_HEIGHT } from "../camera/CameraController.ts";
import type { PlanAccentId } from "../domain/planAccent.ts";
import type {
  CycleMembership,
  CycleRow,
  Goal,
  SchedulePlacement,
  TrackLayout,
} from "../domain/types.ts";
import { bandForTrack } from "../projection/layout.ts";
import { isochroneY, screenXFromContentX } from "../projection/screen.ts";
import type { ScaleLayout } from "../projection/types.ts";
import type { StoredDependency } from "../store/dependenciesSlice.ts";
import { strokeDependencyArc } from "./arcs.ts";
import type { CalendarColors } from "./colors.ts";
import { cardLod } from "./lod.ts";
import { cycleScreenRect, paintCalendar } from "./paintCalendar.ts";

export type NowHud = {
  readonly visible: boolean;
  readonly direction: "up" | "down";
};

export type SceneModel = {
  readonly tracks: readonly TrackLayout[];
  readonly cycles: readonly CycleRow[];
  readonly goals: readonly Goal[];
  readonly schedule: readonly SchedulePlacement[];
  readonly dependencies: readonly StoredDependency[];
  readonly layout: ScaleLayout;
  readonly accentsByPlan: ReadonlyMap<string, PlanAccentId>;
  readonly membershipsByCycle: ReadonlyMap<string, CycleMembership>;
  readonly scheduleByGoal: ReadonlyMap<string, SchedulePlacement>;
};

export type SceneNodes = {
  readonly canvas: HTMLCanvasElement;
  readonly overlay: HTMLDivElement;
  readonly headers: HTMLDivElement;
  readonly headerNodes: ReadonlyMap<string, HTMLElement>;
  readonly cardNodes: ReadonlyMap<string, HTMLElement>;
};

export type CanvasBuffer = {
  width: number;
  height: number;
  ratio: number;
};

function requireContext(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const context = canvas.getContext("2d");
  if (context === null) {
    throw new Error("Canvas 2D is unavailable");
  }
  return context;
}

function nowHudFromCamera(camera: CameraController, model: SceneModel): NowHud {
  const snapshot = camera.getSnapshot();
  const viewport = snapshot.viewport;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const band of model.layout.bands) {
    const left = screenXFromContentX(band.contentLeft, snapshot, viewport);
    const right = screenXFromContentX(band.contentRight, snapshot, viewport);
    const visibleLeft = Math.max(0, Math.min(left, right));
    const visibleRight = Math.min(viewport.width, Math.max(left, right));
    if (visibleRight < visibleLeft) {
      continue;
    }
    const samples = [
      visibleLeft,
      (visibleLeft + visibleRight) / 2,
      visibleRight,
    ];
    for (const x of samples) {
      const y = isochroneY(x, snapshot.nowMs, snapshot, model.layout, viewport);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
  }
  if (!Number.isFinite(minY) || !Number.isFinite(maxY)) {
    const y = isochroneY(
      viewport.centerX,
      snapshot.nowMs,
      snapshot,
      model.layout,
      viewport,
    );
    minY = y;
    maxY = y;
  }
  const fullyAbove = maxY < TRACK_HEADER_HEIGHT + 8;
  const fullyBelow = minY > viewport.height - 8;
  if (!fullyAbove && !fullyBelow) {
    return { visible: false, direction: "down" };
  }
  return {
    visible: true,
    direction: fullyAbove ? "up" : "down",
  };
}

export function resizeCanvasBuffer(
  canvas: HTMLCanvasElement,
  buffer: CanvasBuffer,
  width: number,
  height: number,
  ratio: number,
): void {
  const pixelWidth = Math.max(1, Math.floor(width * ratio));
  const pixelHeight = Math.max(1, Math.floor(height * ratio));
  if (
    buffer.width === pixelWidth &&
    buffer.height === pixelHeight &&
    buffer.ratio === ratio
  ) {
    return;
  }
  canvas.width = pixelWidth;
  canvas.height = pixelHeight;
  canvas.style.width = `${String(width)}px`;
  canvas.style.height = `${String(height)}px`;
  buffer.width = pixelWidth;
  buffer.height = pixelHeight;
  buffer.ratio = ratio;
}

export function paintScene(
  camera: CameraController,
  nodes: SceneNodes,
  buffer: CanvasBuffer,
  model: SceneModel,
  colors: CalendarColors,
  setNowHud: (update: (current: NowHud) => NowHud) => void,
): void {
  const snapshot = camera.getSnapshot();
  const layout = model.layout;
  const ratio = window.devicePixelRatio;
  const width = snapshot.viewport.width;
  const height = snapshot.viewport.height;
  resizeCanvasBuffer(nodes.canvas, buffer, width, height, ratio);
  const context = requireContext(nodes.canvas);
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  paintCalendar(
    context,
    snapshot,
    {
      tracks: model.tracks,
      accentsByPlan: model.accentsByPlan,
      layout,
    },
    colors,
  );

  for (const [trackId, node] of nodes.headerNodes) {
    const band = bandForTrack(layout, trackId);
    const left = screenXFromContentX(
      band.contentLeft,
      snapshot,
      snapshot.viewport,
    );
    const right = screenXFromContentX(
      band.contentRight,
      snapshot,
      snapshot.viewport,
    );
    const bandWidth = Math.max(0, right - left);
    node.style.transform = `translate3d(${String(left)}px, 0, 0)`;
    node.style.width = `${String(bandWidth)}px`;
    node.dataset.density =
      bandWidth < 72 ? "dot" : bandWidth < 128 ? "name" : "full";
  }

  const rects = new Map<
    string,
    { left: number; top: number; width: number; height: number }
  >();
  for (const cycle of model.cycles) {
    const membership = model.membershipsByCycle.get(cycle.cycle);
    const node = nodes.cardNodes.get(cycle.cycle);
    if (membership === undefined || node === undefined) {
      if (node !== undefined) {
        node.style.display = "none";
      }
      continue;
    }
    const rect = cycleScreenRect(cycle, membership, snapshot, layout);
    if (
      rect === null ||
      rect.top + rect.height < TRACK_HEADER_HEIGHT ||
      rect.top > snapshot.viewport.height ||
      rect.left + rect.width < 0 ||
      rect.left > snapshot.viewport.width
    ) {
      node.style.display = "none";
      continue;
    }
    rects.set(cycle.cycle, rect);
    const lod = cardLod(rect.width, rect.height);
    node.style.display = "flex";
    node.dataset.lod = lod;
    node.style.width = `${String(rect.width)}px`;
    node.style.height = `${String(rect.height)}px`;
    node.style.transform = `translate3d(${String(rect.left)}px, ${String(rect.top)}px, 0)`;
  }

  for (const dependency of model.dependencies) {
    const blockerSchedule = model.scheduleByGoal.get(dependency.edge.blocker);
    const blockedSchedule = model.scheduleByGoal.get(dependency.edge.blocked);
    if (blockerSchedule === undefined || blockedSchedule === undefined) {
      continue;
    }
    const from = rects.get(blockerSchedule.cycle);
    const to = rects.get(blockedSchedule.cycle);
    if (from === undefined || to === undefined) {
      continue;
    }
    strokeDependencyArc(context, from, to, colors.dependency);
  }

  const nextHud = nowHudFromCamera(camera, model);
  setNowHud((current) => {
    if (
      current.visible === nextHud.visible &&
      current.direction === nextHud.direction
    ) {
      return current;
    }
    return nextHud;
  });
}
