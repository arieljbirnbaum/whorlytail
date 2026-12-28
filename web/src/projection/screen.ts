import { contentXToScale, scaleToContentX } from "./layout.ts";
import type {
  Camera,
  HeaderStrip,
  ScaleLayout,
  ScreenPoint,
  Viewport,
  WorldPoint,
} from "./types.ts";

export function pixelsPerMs(scale: number, camera: Camera): number {
  return camera.zt / scale;
}

export function projectScreen(
  point: WorldPoint,
  camera: Camera,
  layout: ScaleLayout,
  viewport: Viewport,
): ScreenPoint {
  if (point.s <= 0 || camera.zs === 0 || camera.zt === 0) {
    throw new Error("Projection requires positive scale and non-zero zooms");
  }
  return {
    x: screenXFromContentX(scaleToContentX(layout, point.s), camera, viewport),
    y: screenYFromTime(point.t, point.s, camera, viewport),
  };
}

export function inverseScreen(
  screen: ScreenPoint,
  camera: Camera,
  layout: ScaleLayout,
  viewport: Viewport,
): WorldPoint {
  if (camera.zs === 0 || camera.zt === 0) {
    throw new Error("Inverse projection requires non-zero zooms");
  }
  const s = contentXToScale(
    layout,
    contentXFromScreenX(screen.x, camera, viewport),
  );
  return { s, t: timeFromScreenY(screen.y, s, camera, viewport) };
}

export function contentXFromScreenX(
  screenX: number,
  camera: Camera,
  viewport: Viewport,
): number {
  return camera.x0 + (screenX - viewport.centerX) / camera.zs;
}

export function screenXFromContentX(
  contentX: number,
  camera: Camera,
  viewport: Viewport,
): number {
  return viewport.centerX + camera.zs * (contentX - camera.x0);
}

export function screenYFromTime(
  timeMs: number,
  scale: number,
  camera: Camera,
  viewport: Viewport,
): number {
  return viewport.centerY + pixelsPerMs(scale, camera) * (timeMs - camera.t0);
}

export function timeFromScreenY(
  screenY: number,
  scale: number,
  camera: Camera,
  viewport: Viewport,
): number {
  return camera.t0 + ((screenY - viewport.centerY) * scale) / camera.zt;
}

export function isochroneY(
  screenX: number,
  timeMs: number,
  camera: Camera,
  layout: ScaleLayout,
  viewport: Viewport,
): number {
  const contentX = contentXFromScreenX(screenX, camera, viewport);
  const scale = contentXToScale(layout, contentX);
  return screenYFromTime(timeMs, scale, camera, viewport);
}

/** Flat across each track, straight across each gutter, flat to both edges. */
export function isochronePolyline(
  timeMs: number,
  camera: Camera,
  layout: ScaleLayout,
  viewport: Viewport,
): readonly ScreenPoint[] {
  const points: ScreenPoint[] = [];
  for (const band of layout.bands) {
    const y = screenYFromTime(timeMs, band.scale, camera, viewport);
    points.push(
      { x: screenXFromContentX(band.contentLeft, camera, viewport), y },
      { x: screenXFromContentX(band.contentRight, camera, viewport), y },
    );
  }
  const first = points[0];
  const last = points[points.length - 1];
  if (first === undefined || last === undefined) {
    const y = screenYFromTime(
      timeMs,
      contentXToScale(layout, 0),
      camera,
      viewport,
    );
    return [
      { x: 0, y },
      { x: viewport.width, y },
    ];
  }
  if (first.x > 0) {
    points.unshift({ x: 0, y: first.y });
  }
  if (last.x < viewport.width) {
    points.push({ x: viewport.width, y: last.y });
  }
  return points;
}

export function viewportFromSize(
  width: number,
  height: number,
  headerStrip: HeaderStrip,
): Viewport {
  return {
    top: headerStrip.height,
    headersLeft: headerStrip.left,
    width,
    height,
    centerX: width / 2,
    centerY: headerStrip.height + (height - headerStrip.height) / 2,
  };
}
