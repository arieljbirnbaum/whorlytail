import type { CameraController } from "../camera/CameraController.ts";
import { TRACK_HEADER_HEIGHT } from "../camera/CameraController.ts";
import type { CycleMembership, CycleRow } from "../domain/types.ts";
import { bandForTrack } from "../projection/layout.ts";
import {
  isochronePolyline,
  isochroneY,
  screenXFromContentX,
} from "../projection/screen.ts";
import type { ScaleLayout } from "../projection/types.ts";
import type { CalendarColors } from "./colors.ts";
import { cardLod } from "./lod.ts";
import { NOW_PILL_RIGHT_PX, placeNowPill } from "./nowPill.ts";
import { cycleScreenRect, paintCalendar } from "./paintCalendar.ts";

export type SceneModel = {
  readonly cycles: readonly CycleRow[];
  readonly layout: ScaleLayout;
  readonly membershipsByCycle: ReadonlyMap<string, CycleMembership>;
};

export type PillSize = { readonly width: number; readonly height: number };

export type SceneNodes = {
  readonly canvas: HTMLCanvasElement;
  readonly nowLines: readonly SVGPolylineElement[];
  readonly nowPill: HTMLElement;
  readonly nowPillSize: PillSize;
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
): void {
  const snapshot = camera.getSnapshot();
  const layout = model.layout;
  const ratio = window.devicePixelRatio;
  const width = snapshot.viewport.width;
  const height = snapshot.viewport.height;
  resizeCanvasBuffer(nodes.canvas, buffer, width, height, ratio);
  const context = requireContext(nodes.canvas);
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  paintCalendar(context, snapshot, layout, colors);

  const nowPoints = isochronePolyline(
    snapshot.nowMs,
    snapshot,
    layout,
    snapshot.viewport,
  )
    .map((point) => `${String(point.x)},${String(point.y)}`)
    .join(" ");
  for (const line of nodes.nowLines) {
    line.setAttribute("points", nowPoints);
  }

  const pillCenterX = width - NOW_PILL_RIGHT_PX - nodes.nowPillSize.width / 2;
  const pill = placeNowPill(
    isochroneY(
      pillCenterX,
      snapshot.nowMs,
      snapshot,
      layout,
      snapshot.viewport,
    ),
    nodes.nowPillSize.height,
    snapshot.viewport,
  );
  nodes.nowPill.dataset.dir = pill.direction;
  nodes.nowPill.style.transform = `translate3d(0, ${String(pill.top)}px, 0)`;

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
    const lod = cardLod(rect.width, rect.height);
    node.style.display = "flex";
    node.dataset.lod = lod;
    node.style.width = `${String(rect.width)}px`;
    node.style.height = `${String(rect.height)}px`;
    node.style.transform = `translate3d(${String(rect.left)}px, ${String(rect.top)}px, 0)`;
  }
}
