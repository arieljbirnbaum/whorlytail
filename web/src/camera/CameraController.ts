import { WEEK_MS } from "../domain/scale.ts";
import {
  cameraAfterCursorZoom,
  cameraAfterPan,
  cameraAfterPinch,
  cameraAfterWheelPan,
  cameraCenteredOnNow,
  cameraTowardNow,
  type GestureKind,
  initialZooms,
  lockPinch,
  lockPointer,
  type PanLock,
  type PinchLock,
  type WheelModifiers,
  wheelIntent,
} from "../projection/gestures.ts";
import { viewportFromSize } from "../projection/screen.ts";
import type { Camera, ScaleLayout, Viewport } from "../projection/types.ts";

export type CameraSnapshot = Camera & {
  readonly gesture: GestureKind;
  readonly viewport: Viewport;
  readonly nowMs: number;
};

type Listener = () => void;

const HEADER_HEIGHT = 36;
const NOW_EASE = 0.18;

export class CameraController {
  private camera: Camera;
  private gesture: GestureKind;
  private viewport: Viewport;
  private layout: ScaleLayout;
  private nowMs: number;
  private listeners: Set<Listener>;
  private frame: number | null;
  private panLock: PanLock | null;
  private pinchLock: PinchLock | null;
  private pointers: Map<number, { x: number; y: number }>;
  private animatingNow: boolean;
  private sized: boolean;

  constructor(layout: ScaleLayout, nowMs: number) {
    this.layout = layout;
    this.nowMs = nowMs;
    this.viewport = viewportFromSize(1440, 900, HEADER_HEIGHT);
    const fitted = cameraCenteredOnNow(
      { s0: WEEK_MS, t0: nowMs, zs: 1, zt: 1 },
      nowMs,
      layout,
      this.viewport,
    );
    const zooms = initialZooms(this.viewport, fitted.s0);
    this.camera = { ...fitted, zs: zooms.zs, zt: zooms.zt };
    this.gesture = "idle";
    this.listeners = new Set();
    this.frame = null;
    this.panLock = null;
    this.pinchLock = null;
    this.pointers = new Map();
    this.animatingNow = false;
    this.sized = false;
  }

  getSnapshot(): CameraSnapshot {
    return {
      ...this.camera,
      gesture: this.gesture,
      viewport: this.viewport,
      nowMs: this.nowMs,
    };
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  setLayout(layout: ScaleLayout): void {
    if (this.layout === layout) {
      return;
    }
    this.layout = layout;
    this.emit();
  }

  setNow(nowMs: number): void {
    this.nowMs = nowMs;
    this.emit();
  }

  resize(width: number, height: number): void {
    this.viewport = viewportFromSize(width, height, HEADER_HEIGHT);
    if (!this.sized) {
      const fitted = cameraCenteredOnNow(
        this.camera,
        this.nowMs,
        this.layout,
        this.viewport,
      );
      const zooms = initialZooms(this.viewport, fitted.s0);
      this.camera = { ...fitted, zs: zooms.zs, zt: zooms.zt };
      this.sized = true;
    }
    this.emit();
  }

  centerOnNow(): void {
    this.animatingNow = true;
    this.gesture = "animate";
    this.scheduleFrame();
  }

  pointerDown(pointerId: number, x: number, y: number): void {
    this.animatingNow = false;
    this.pointers.set(pointerId, { x, y });
    this.syncGestureFromPointers();
  }

  pointerMove(pointerId: number, x: number, y: number): void {
    if (!this.pointers.has(pointerId)) {
      return;
    }
    this.pointers.set(pointerId, { x, y });
    this.applyActiveGesture();
  }

  pointerUp(pointerId: number): void {
    this.pointers.delete(pointerId);
    this.syncGestureFromPointers();
  }

  wheel(
    deltaX: number,
    deltaY: number,
    modifiers: WheelModifiers,
    cursorX: number,
    cursorY: number,
  ): void {
    this.animatingNow = false;
    const intent = wheelIntent(deltaX, deltaY, modifiers, {
      x: cursorX,
      y: cursorY,
    });
    if (intent.kind === "zoom") {
      this.camera = cameraAfterCursorZoom(
        this.camera,
        intent.factor,
        intent.cursor,
        this.layout,
        this.viewport,
      );
    } else {
      this.camera = cameraAfterWheelPan(
        this.camera,
        intent.dx,
        intent.dy,
        this.layout,
        this.viewport,
      );
    }
    this.gesture = "idle";
    this.emit();
  }

  private syncGestureFromPointers(): void {
    const points = [...this.pointers.values()];
    const first = points[0];
    const second = points[1];
    if (first !== undefined && second !== undefined) {
      this.pinchLock = lockPinch(
        first,
        second,
        this.camera,
        this.layout,
        this.viewport,
      );
      this.panLock = null;
      this.gesture = "pinch";
      this.emit();
      return;
    }
    if (first !== undefined) {
      this.panLock = lockPointer(
        first,
        this.camera,
        this.layout,
        this.viewport,
      );
      this.pinchLock = null;
      this.gesture = "pan";
      this.emit();
      return;
    }
    this.panLock = null;
    this.pinchLock = null;
    this.gesture = "idle";
    this.emit();
  }

  private applyActiveGesture(): void {
    const points = [...this.pointers.values()];
    const first = points[0];
    const second = points[1];
    if (
      this.gesture === "pinch" &&
      this.pinchLock !== null &&
      first !== undefined &&
      second !== undefined
    ) {
      this.camera = cameraAfterPinch(
        this.pinchLock,
        first,
        second,
        this.layout,
        this.viewport,
      );
      this.emit();
      return;
    }
    if (
      this.gesture === "pan" &&
      this.panLock !== null &&
      first !== undefined
    ) {
      this.camera = cameraAfterPan(
        this.panLock,
        first,
        this.camera,
        this.layout,
        this.viewport,
      );
      this.emit();
    }
  }

  private scheduleFrame(): void {
    if (this.frame !== null) {
      return;
    }
    this.frame = requestAnimationFrame(() => {
      this.frame = null;
      this.tickAnimation();
    });
  }

  private tickAnimation(): void {
    if (!this.animatingNow) {
      return;
    }
    const remaining = Math.abs(this.nowMs - this.camera.t0);
    if (remaining < 1) {
      this.camera = { ...this.camera, t0: this.nowMs };
      this.animatingNow = false;
      this.gesture = "idle";
      this.emit();
      return;
    }
    this.camera = cameraTowardNow(this.camera, this.nowMs, NOW_EASE);
    this.emit();
    this.scheduleFrame();
  }

  private emit(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }
}

export const TRACK_HEADER_HEIGHT = HEADER_HEIGHT;
