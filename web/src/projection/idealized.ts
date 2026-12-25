import type { IdealizedCamera, ScreenPoint, WorldPoint } from "./types.ts";

export function idealizedProject(
  point: WorldPoint,
  camera: IdealizedCamera,
): ScreenPoint {
  if (point.s <= 0 || camera.s0 <= 0) {
    throw new Error("Scale coordinates must be positive");
  }
  return {
    x: camera.zs * Math.log(camera.s0 / point.s),
    y: camera.zt * (camera.s0 / point.s) * (point.t - camera.t0),
  };
}

export function idealizedInverse(
  screen: ScreenPoint,
  camera: IdealizedCamera,
): WorldPoint {
  if (camera.s0 <= 0 || camera.zs === 0 || camera.zt === 0) {
    throw new Error("Camera zooms and scale must be non-zero");
  }
  const s = camera.s0 / Math.exp(screen.x / camera.zs);
  const t = camera.t0 + (screen.y * s) / (camera.zt * camera.s0);
  return { s, t };
}
