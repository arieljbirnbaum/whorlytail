import { contentXToScale } from "./layout.ts";
import { cameraScale, contentXFromScreenX, inverseScreen } from "./screen.ts";
import type {
  Camera,
  ScaleLayout,
  ScreenPoint,
  Viewport,
  WorldPoint,
} from "./types.ts";

export const SCALE_ZOOM_MIN = 0.7;
export const SCALE_ZOOM_MAX = 2.8;
export const TIME_ZOOM_MIN = 1e-8;
export const TIME_ZOOM_MAX = 2e-5;
export const PINCH_AXIS_GUARD_PX = 12;

export type GestureKind = "idle" | "pan" | "pinch" | "animate";

export type WheelModifiers = {
  readonly shiftKey: boolean;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
};

export type WheelPan = {
  readonly kind: "pan";
  readonly dx: number;
  readonly dy: number;
};

export type WheelZoom = {
  readonly kind: "zoom";
  readonly factor: number;
  readonly cursor: ScreenPoint;
};

export type WheelIntent = WheelPan | WheelZoom;

export type PanLock = {
  readonly contentX: number;
  readonly world: WorldPoint;
};

export type PinchLock = {
  readonly first: PanLock;
  readonly second: PanLock;
  readonly midpoint: PanLock;
  readonly startDistanceX: number;
  readonly startDistanceY: number;
  readonly startCamera: Camera;
};

export function clampScaleZoom(zoom: number): number {
  return Math.min(SCALE_ZOOM_MAX, Math.max(SCALE_ZOOM_MIN, zoom));
}

export function clampTimeZoom(zoom: number): number {
  return Math.min(TIME_ZOOM_MAX, Math.max(TIME_ZOOM_MIN, zoom));
}

export function lockPointer(
  screen: ScreenPoint,
  camera: Camera,
  layout: ScaleLayout,
  viewport: Viewport,
): PanLock {
  return {
    contentX: contentXFromScreenX(screen.x, camera, viewport),
    world: inverseScreen(screen, camera, layout, viewport),
  };
}

export function cameraAfterPan(
  lock: PanLock,
  screen: ScreenPoint,
  camera: Camera,
  layout: ScaleLayout,
  viewport: Viewport,
): Camera {
  const x0 = lock.contentX - (screen.x - viewport.centerX) / camera.zs;
  const s0 = contentXToScale(layout, x0);
  const t0 =
    lock.world.t -
    ((screen.y - viewport.centerY) * lock.world.s) / (camera.zt * s0);
  return { ...camera, x0, t0 };
}

export function lockPinch(
  first: ScreenPoint,
  second: ScreenPoint,
  camera: Camera,
  layout: ScaleLayout,
  viewport: Viewport,
): PinchLock {
  const midpoint: ScreenPoint = {
    x: (first.x + second.x) / 2,
    y: (first.y + second.y) / 2,
  };
  return {
    first: lockPointer(first, camera, layout, viewport),
    second: lockPointer(second, camera, layout, viewport),
    midpoint: lockPointer(midpoint, camera, layout, viewport),
    startDistanceX: second.x - first.x,
    startDistanceY: second.y - first.y,
    startCamera: camera,
  };
}

function pinchZoom(
  start: number,
  current: number,
  zoom: number,
  clamp: (value: number) => number,
): number {
  if (
    Math.abs(start) < PINCH_AXIS_GUARD_PX ||
    Math.abs(current) < PINCH_AXIS_GUARD_PX
  ) {
    return zoom;
  }
  return clamp(zoom * (Math.abs(current) / Math.abs(start)));
}

export function cameraAfterPinch(
  lock: PinchLock,
  first: ScreenPoint,
  second: ScreenPoint,
  layout: ScaleLayout,
  viewport: Viewport,
): Camera {
  const distanceX = second.x - first.x;
  const distanceY = second.y - first.y;
  const zs = pinchZoom(
    lock.startDistanceX,
    distanceX,
    lock.startCamera.zs,
    clampScaleZoom,
  );
  const zt = pinchZoom(
    lock.startDistanceY,
    distanceY,
    lock.startCamera.zt,
    clampTimeZoom,
  );
  const zoomed: Camera = { ...lock.startCamera, zs, zt };
  const midpoint: ScreenPoint = {
    x: (first.x + second.x) / 2,
    y: (first.y + second.y) / 2,
  };
  return cameraAfterPan(lock.midpoint, midpoint, zoomed, layout, viewport);
}

export function wheelIntent(
  deltaX: number,
  deltaY: number,
  modifiers: WheelModifiers,
  cursor: ScreenPoint,
): WheelIntent {
  if (modifiers.ctrlKey || modifiers.metaKey) {
    const factor = Math.exp(-deltaY * 0.002);
    return { kind: "zoom", factor, cursor };
  }
  if (modifiers.shiftKey) {
    const dx = deltaX !== 0 ? deltaX : deltaY;
    return { kind: "pan", dx, dy: 0 };
  }
  return { kind: "pan", dx: deltaX, dy: deltaY };
}

export function cameraAfterWheelPan(
  camera: Camera,
  dx: number,
  dy: number,
  layout: ScaleLayout,
  viewport: Viewport,
): Camera {
  const center: ScreenPoint = { x: viewport.centerX, y: viewport.centerY };
  const lock = lockPointer(center, camera, layout, viewport);
  const moved: ScreenPoint = {
    x: viewport.centerX - dx,
    y: viewport.centerY - dy,
  };
  return cameraAfterPan(lock, moved, camera, layout, viewport);
}

export function cameraAfterCursorZoom(
  camera: Camera,
  factor: number,
  cursor: ScreenPoint,
  layout: ScaleLayout,
  viewport: Viewport,
): Camera {
  const lock = lockPointer(cursor, camera, layout, viewport);
  const zoomed: Camera = {
    ...camera,
    zs: clampScaleZoom(camera.zs * factor),
    zt: clampTimeZoom(camera.zt * factor),
  };
  return cameraAfterPan(lock, cursor, zoomed, layout, viewport);
}

export function cameraCenteredOnNow(
  camera: Camera,
  nowMs: number,
  layout: ScaleLayout,
  viewport: Viewport,
): Camera {
  const strip = layout.contentMax - layout.contentMin;
  const fittedWidth = strip * camera.zs;
  let contentAtCenter = (layout.contentMin + layout.contentMax) / 2;
  if (fittedWidth > viewport.width - 24) {
    contentAtCenter = layout.contentMin - (12 - viewport.centerX) / camera.zs;
  }
  return { ...camera, x0: contentAtCenter, t0: nowMs };
}

export function cameraTowardNow(
  camera: Camera,
  nowMs: number,
  amount: number,
): Camera {
  const t0 = camera.t0 + (nowMs - camera.t0) * amount;
  return { ...camera, t0 };
}

export function initialZooms(
  viewport: Viewport,
  referenceScale: number,
): {
  readonly zs: number;
  readonly zt: number;
} {
  const usable = Math.max(240, viewport.height - 48);
  const zt = clampTimeZoom(usable / (referenceScale * 3));
  return { zs: 1, zt };
}

export function fittedReferenceScale(
  camera: Camera,
  layout: ScaleLayout,
): number {
  return cameraScale(layout, camera);
}
