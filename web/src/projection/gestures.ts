import { contentXFromScreenX, inverseScreen } from "./screen.ts";
import type {
  Camera,
  ScaleLayout,
  ScreenPoint,
  Viewport,
  WorldPoint,
} from "./types.ts";

export const SCALE_ZOOM_MIN = 0.47;
export const SCALE_ZOOM_MAX = 1.87;
export const TIME_ZOOM_MIN = 24;
export const TIME_ZOOM_MAX = 12_000;
export const PINCH_AXIS_GUARD_PX = 12;
const VERTICAL_PAN_SLOP_PX = 6;
const HORIZONTAL_STRIDE_PX = 16;
const INITIAL_VISIBLE_CYCLES = 3;
const INITIAL_EDGE_PX = 12;

export type GestureKind = "idle" | "pan" | "pinch";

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

/** Zoom at the last separation, before clamping to the camera's range. */
type PinchAxis = {
  readonly separation: number;
  readonly zoom: number;
};

export type PinchLock = {
  readonly midpoint: PanLock;
  readonly x: PinchAxis;
  readonly y: PinchAxis;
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
  viewport: Viewport,
): Camera {
  const x0 = lock.contentX - (screen.x - viewport.centerX) / camera.zs;
  const t0 =
    lock.world.t - ((screen.y - viewport.centerY) * lock.world.s) / camera.zt;
  return { ...camera, x0, t0 };
}

/** Travel since the pan last made a full stride sideways. */
export type PanTravel = { readonly dx: number; readonly dy: number };

export const NO_TRAVEL: PanTravel = { dx: 0, dy: 0 };

export type LatchedPan = {
  readonly kind: "horizontal" | "vertical";
  readonly travel: PanTravel;
};

/**
 * Tells a vertical pan from the drift of a horizontal one. Each sideways stride
 * forgives the drift made along it, so a long drag never adds up to a vertical
 * pan, while turning to vertical is noticed within one stride.
 */
export function latchedPan(
  before: PanTravel,
  dx: number,
  dy: number,
): LatchedPan {
  const travel: PanTravel = { dx: before.dx + dx, dy: before.dy + dy };
  const across = Math.abs(travel.dx);
  const along = Math.abs(travel.dy);
  if (along >= VERTICAL_PAN_SLOP_PX && along > across) {
    return { kind: "vertical", travel };
  }
  return {
    kind: "horizontal",
    travel: across >= HORIZONTAL_STRIDE_PX ? NO_TRAVEL : travel,
  };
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
    midpoint: lockPointer(midpoint, camera, layout, viewport),
    x: { separation: Math.abs(second.x - first.x), zoom: camera.zs },
    y: { separation: Math.abs(second.y - first.y), zoom: camera.zt },
  };
}

/**
 * Zoom holds while either separation is inside the guard, so the first move
 * after leaving it scales from the held zoom. The zoom stays unclamped so that
 * pinching past a limit and back returns to where the gesture started.
 */
function movePinchAxis(axis: PinchAxis, separation: number): PinchAxis {
  if (
    axis.separation < PINCH_AXIS_GUARD_PX ||
    separation < PINCH_AXIS_GUARD_PX
  ) {
    return { separation, zoom: axis.zoom };
  }
  return { separation, zoom: axis.zoom * (separation / axis.separation) };
}

export function movePinch(
  lock: PinchLock,
  first: ScreenPoint,
  second: ScreenPoint,
): PinchLock {
  return {
    midpoint: lock.midpoint,
    x: movePinchAxis(lock.x, Math.abs(second.x - first.x)),
    y: movePinchAxis(lock.y, Math.abs(second.y - first.y)),
  };
}

export function cameraAfterPinch(
  lock: PinchLock,
  first: ScreenPoint,
  second: ScreenPoint,
  camera: Camera,
  viewport: Viewport,
): Camera {
  const zoomed: Camera = {
    ...camera,
    zs: clampScaleZoom(lock.x.zoom),
    zt: clampTimeZoom(lock.y.zoom),
  };
  const midpoint: ScreenPoint = {
    x: (first.x + second.x) / 2,
    y: (first.y + second.y) / 2,
  };
  return cameraAfterPan(lock.midpoint, midpoint, zoomed, viewport);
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
  cursor: ScreenPoint,
  layout: ScaleLayout,
  viewport: Viewport,
): Camera {
  const lock = lockPointer(cursor, camera, layout, viewport);
  const moved: ScreenPoint = { x: cursor.x - dx, y: cursor.y - dy };
  return cameraAfterPan(lock, moved, camera, viewport);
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
  return cameraAfterPan(lock, cursor, zoomed, viewport);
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
  if (fittedWidth > viewport.width - 2 * INITIAL_EDGE_PX) {
    // Tracks run coarse to fine, so the right end frames the finest track.
    contentAtCenter =
      layout.contentMax -
      (viewport.width - INITIAL_EDGE_PX - viewport.centerX) / camera.zs;
  }
  return { ...camera, x0: contentAtCenter, t0: nowMs };
}

export function initialZooms(viewport: Viewport): {
  readonly zs: number;
  readonly zt: number;
} {
  const usable = Math.max(240, viewport.height - 48);
  const zt = clampTimeZoom(usable / INITIAL_VISIBLE_CYCLES);
  return { zs: 1, zt };
}
