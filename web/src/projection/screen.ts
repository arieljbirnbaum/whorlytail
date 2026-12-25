import { contentXToScale, scaleToContentX } from "./layout.ts";
import type {
  Camera,
  ScaleLayout,
  ScreenPoint,
  Viewport,
  WorldPoint,
} from "./types.ts";

export function projectScreen(
  point: WorldPoint,
  camera: Camera,
  layout: ScaleLayout,
  viewport: Viewport,
): ScreenPoint {
  if (point.s <= 0 || camera.s0 <= 0 || camera.zs === 0 || camera.zt === 0) {
    throw new Error("Projection requires positive scale and non-zero zooms");
  }
  const contentX = scaleToContentX(layout, point.s);
  const contentX0 = scaleToContentX(layout, camera.s0);
  return {
    x: viewport.centerX + camera.zs * (contentX - contentX0),
    y:
      viewport.centerY +
      camera.zt * (camera.s0 / point.s) * (point.t - camera.t0),
  };
}

export function inverseScreen(
  screen: ScreenPoint,
  camera: Camera,
  layout: ScaleLayout,
  viewport: Viewport,
): WorldPoint {
  if (camera.s0 <= 0 || camera.zs === 0 || camera.zt === 0) {
    throw new Error(
      "Inverse projection requires positive scale and non-zero zooms",
    );
  }
  const contentX0 = scaleToContentX(layout, camera.s0);
  const contentX = contentX0 + (screen.x - viewport.centerX) / camera.zs;
  const s = contentXToScale(layout, contentX);
  const t =
    camera.t0 + ((screen.y - viewport.centerY) * s) / (camera.zt * camera.s0);
  return { s, t };
}

export function contentXFromScreenX(
  screenX: number,
  camera: Camera,
  layout: ScaleLayout,
  viewport: Viewport,
): number {
  const contentX0 = scaleToContentX(layout, camera.s0);
  return contentX0 + (screenX - viewport.centerX) / camera.zs;
}

export function screenXFromContentX(
  contentX: number,
  camera: Camera,
  layout: ScaleLayout,
  viewport: Viewport,
): number {
  const contentX0 = scaleToContentX(layout, camera.s0);
  return viewport.centerX + camera.zs * (contentX - contentX0);
}

export function screenYFromTime(
  timeMs: number,
  scale: number,
  camera: Camera,
  viewport: Viewport,
): number {
  return (
    viewport.centerY + camera.zt * (camera.s0 / scale) * (timeMs - camera.t0)
  );
}

export function isochroneY(
  screenX: number,
  timeMs: number,
  camera: Camera,
  layout: ScaleLayout,
  viewport: Viewport,
): number {
  const world = inverseScreen(
    { x: screenX, y: viewport.centerY },
    camera,
    layout,
    viewport,
  );
  return screenYFromTime(timeMs, world.s, camera, viewport);
}

export function viewportFromSize(
  width: number,
  height: number,
  headerHeight: number,
): Viewport {
  return {
    width,
    height,
    centerX: width / 2,
    centerY: headerHeight + (height - headerHeight) / 2,
  };
}
