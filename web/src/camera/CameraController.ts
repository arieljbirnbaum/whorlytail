import {
  cameraAfterCursorZoom,
  cameraAfterPan,
  cameraAfterPinch,
  cameraAfterWheelPan,
  cameraCenteredOnNow,
  type GestureKind,
  initialZooms,
  latchedPan,
  lockPinch,
  lockPointer,
  movePinch,
  NO_TRAVEL,
  type PanLock,
  type PanTravel,
  type PinchLock,
  type WheelModifiers,
  type WheelPan,
  wheelIntent,
} from "../projection/gestures.ts";
import { pixelsPerMs, viewportFromSize } from "../projection/screen.ts";
import type {
  Camera,
  ScaleLayout,
  ScreenPoint,
  Viewport,
} from "../projection/types.ts";
import { type LatchMotion, type NowLatch, springOffset } from "./nowLatch.ts";

export type CameraSnapshot = Camera & {
  readonly gesture: GestureKind;
  readonly latch: NowLatch["kind"];
  readonly viewport: Viewport;
  readonly nowMs: number;
};

type Listener = () => void;

const UNSIZED_VIEWPORT = viewportFromSize(1440, 900, 0);
const SPRING_REST_PX = 0.5;
/** A pause this long ends one wheel or trackpad pan and starts the next. */
const WHEEL_PAN_GAP_MS = 200;

export class CameraController {
  private camera: Camera;
  private gesture: GestureKind;
  private latch: NowLatch;
  private viewport: Viewport;
  private layout: ScaleLayout;
  private nowMs: number;
  private listeners: Set<Listener>;
  private frame: number | null;
  private panLock: PanLock | null;
  private panPoint: ScreenPoint;
  private panTravel: PanTravel;
  private wheelTravel: PanTravel;
  private wheeledAtMs: number;
  private pinchLock: PinchLock | null;
  private pointers: Map<number, ScreenPoint>;
  private sized: boolean;
  private disposed: boolean;

  constructor(layout: ScaleLayout, nowMs: number) {
    this.layout = layout;
    this.nowMs = nowMs;
    this.viewport = UNSIZED_VIEWPORT;
    this.camera = this.firstView({ x0: 0, t0: nowMs, zs: 1, zt: 1 });
    this.gesture = "idle";
    this.latch = { kind: "open" };
    this.listeners = new Set();
    this.frame = null;
    this.panLock = null;
    this.panPoint = { x: 0, y: 0 };
    this.panTravel = NO_TRAVEL;
    this.wheelTravel = NO_TRAVEL;
    this.wheeledAtMs = Number.NEGATIVE_INFINITY;
    this.pinchLock = null;
    this.pointers = new Map();
    this.sized = false;
    this.disposed = false;
  }

  getSnapshot(): CameraSnapshot {
    return {
      ...this.camera,
      gesture: this.gesture,
      latch: this.latch.kind,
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
    if (this.nowMs === nowMs) {
      return;
    }
    this.nowMs = nowMs;
    if (this.latch.kind === "latched") {
      this.camera = { ...this.camera, t0: nowMs };
    }
    this.emit();
  }

  resize(width: number, height: number, headerHeight: number): void {
    this.viewport = viewportFromSize(width, height, headerHeight);
    if (!this.sized) {
      this.camera = this.firstView(this.camera);
      this.sized = true;
    }
    this.emit();
  }

  latchToNow(motion: LatchMotion): void {
    if (this.latch.kind !== "open") {
      return;
    }
    const startOffsetMs = this.camera.t0 - this.nowMs;
    if (motion === "instant" || this.isAtRest(startOffsetMs)) {
      this.finishLatching();
    } else {
      this.latch = {
        kind: "springing",
        startedAtMs: performance.now(),
        startOffsetMs,
      };
      this.scheduleFrame();
    }
    this.syncGestureFromPointers();
  }

  releaseNow(): void {
    if (this.latch.kind === "open") {
      return;
    }
    this.latch = { kind: "open" };
    this.syncGestureFromPointers();
  }

  dispose(): void {
    this.disposed = true;
    if (this.frame !== null) {
      cancelAnimationFrame(this.frame);
      this.frame = null;
    }
    this.listeners.clear();
  }

  pointerDown(pointerId: number, x: number, y: number): void {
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
    timeMs: number,
  ): void {
    const cursor = { x: cursorX, y: cursorY };
    const intent = wheelIntent(deltaX, deltaY, modifiers, cursor);
    if (intent.kind === "zoom") {
      this.moveCamera(
        cameraAfterCursorZoom(
          this.camera,
          intent.factor,
          intent.cursor,
          this.layout,
          this.viewport,
        ),
      );
    } else {
      this.wheelPan(intent, cursor, timeMs);
    }
    this.gesture = "idle";
    this.emit();
  }

  private firstView(camera: Camera): Camera {
    const centered = cameraCenteredOnNow(
      camera,
      this.nowMs,
      this.layout,
      this.viewport,
    );
    return { ...centered, ...initialZooms(this.viewport) };
  }

  /** While `Now` is latched or springing in, only the latch moves time. */
  private moveCamera(next: Camera): void {
    this.camera =
      this.latch.kind === "open" ? next : { ...next, t0: this.camera.t0 };
  }

  private wheelPan(pan: WheelPan, cursor: ScreenPoint, timeMs: number): void {
    let dy = pan.dy;
    if (this.latch.kind !== "open") {
      const continues = timeMs - this.wheeledAtMs < WHEEL_PAN_GAP_MS;
      const step = latchedPan(
        continues ? this.wheelTravel : NO_TRAVEL,
        pan.dx,
        pan.dy,
      );
      this.wheelTravel = step.travel;
      if (step.kind === "vertical") {
        this.latch = { kind: "open" };
        dy = step.travel.dy;
      }
    }
    this.wheeledAtMs = timeMs;
    this.moveCamera(
      cameraAfterWheelPan(
        this.camera,
        pan.dx,
        dy,
        cursor,
        this.layout,
        this.viewport,
      ),
    );
  }

  private pointerPan(lock: PanLock, point: ScreenPoint): void {
    this.moveCamera(cameraAfterPan(lock, point, this.camera, this.viewport));
    if (this.latch.kind !== "open") {
      const step = latchedPan(
        this.panTravel,
        point.x - this.panPoint.x,
        point.y - this.panPoint.y,
      );
      this.panTravel = step.travel;
      if (step.kind === "vertical") {
        this.latch = { kind: "open" };
        const from = { x: point.x, y: point.y - step.travel.dy };
        const released = lockPointer(
          from,
          this.camera,
          this.layout,
          this.viewport,
        );
        this.panLock = released;
        this.moveCamera(
          cameraAfterPan(released, point, this.camera, this.viewport),
        );
      }
    }
    this.panPoint = point;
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
      this.panPoint = first;
      this.panTravel = NO_TRAVEL;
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
      this.pinchLock = movePinch(this.pinchLock, first, second);
      this.moveCamera(
        cameraAfterPinch(
          this.pinchLock,
          first,
          second,
          this.camera,
          this.viewport,
        ),
      );
      this.emit();
      return;
    }
    if (
      this.gesture === "pan" &&
      this.panLock !== null &&
      first !== undefined
    ) {
      this.pointerPan(this.panLock, first);
      this.emit();
    }
  }

  private scheduleFrame(): void {
    if (this.disposed || this.frame !== null) {
      return;
    }
    this.frame = requestAnimationFrame(() => {
      this.frame = null;
      this.tickSpring();
    });
  }

  private tickSpring(): void {
    if (this.disposed || this.latch.kind !== "springing") {
      return;
    }
    const offset = springOffset(
      this.latch.startOffsetMs,
      performance.now() - this.latch.startedAtMs,
    );
    if (this.isAtRest(offset)) {
      this.finishLatching();
    } else {
      this.camera = { ...this.camera, t0: this.nowMs + offset };
      this.scheduleFrame();
    }
    this.emit();
  }

  private finishLatching(): void {
    this.latch = { kind: "latched" };
    this.camera = { ...this.camera, t0: this.nowMs };
  }

  private isAtRest(offsetMs: number): boolean {
    return this.layout.bands.every(
      (band) =>
        Math.abs(offsetMs) * pixelsPerMs(band.scale, this.camera) <
        SPRING_REST_PX,
    );
  }

  private emit(): void {
    if (this.disposed) {
      return;
    }
    for (const listener of this.listeners) {
      listener();
    }
  }
}
