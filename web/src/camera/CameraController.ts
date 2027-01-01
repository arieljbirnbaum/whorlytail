import {
  cameraAfterCursorZoom,
  cameraAfterPan,
  cameraAfterPinch,
  cameraAfterWheelPan,
  cameraCenteredOnNow,
  type GestureKind,
  initialZooms,
  lockPinch,
  lockPointer,
  movePinch,
  type PanLock,
  type PinchLock,
  type WheelModifiers,
  type WheelPan,
  wheelIntent,
} from "../projection/gestures.ts";
import { pixelsPerMs, viewportFromSize } from "../projection/screen.ts";
import type {
  Camera,
  HeaderStrip,
  ScaleLayout,
  ScreenPoint,
  TrackBand,
  Viewport,
} from "../projection/types.ts";
import {
  type LatchEvent,
  type LatchMotion,
  latchOffset,
  type NowLatch,
  nextLatch,
  OPEN_LATCH,
  type PanTravel,
} from "./nowLatch.ts";

export type CameraSnapshot = Camera & {
  readonly gesture: GestureKind;
  readonly latch: NowLatch["kind"];
  readonly viewport: Viewport;
  readonly nowMs: number;
};

type Listener = () => void;

const UNSIZED_VIEWPORT = viewportFromSize(1440, 900, {
  left: 0,
  height: 0,
});
const SPRING_REST_PX = 0.5;

export class CameraController {
  private camera: Camera;
  private gesture: GestureKind;
  private latch: NowLatch;
  private viewport: Viewport;
  private layout: ScaleLayout;
  private nowMs: number;
  private listeners: Set<Listener>;
  private latchListeners: Set<Listener>;
  private frame: number | null;
  private panLock: PanLock | null;
  private pinchLock: PinchLock | null;
  private pointers: Map<number, ScreenPoint>;
  private sized: boolean;
  private disposed: boolean;
  private chronographX0: number | null;

  constructor(layout: ScaleLayout, nowMs: number) {
    this.layout = layout;
    this.nowMs = nowMs;
    this.viewport = UNSIZED_VIEWPORT;
    this.camera = this.firstView({ x0: 0, t0: nowMs, zs: 1, zt: 1 });
    this.gesture = "idle";
    this.latch = OPEN_LATCH;
    this.listeners = new Set();
    this.latchListeners = new Set();
    this.frame = null;
    this.panLock = null;
    this.pinchLock = null;
    this.pointers = new Map();
    this.sized = false;
    this.disposed = false;
    this.chronographX0 = null;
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

  /** Runs only when the latch changes state, never per frame. */
  subscribeToLatch(listener: Listener): () => void {
    this.latchListeners.add(listener);
    return () => {
      this.latchListeners.delete(listener);
    };
  }

  rememberView(): Camera {
    return this.camera;
  }

  restoreView(camera: Camera): void {
    this.camera = camera;
    this.emit();
  }

  placeChronograph(x0: number): void {
    this.chronographX0 = x0;
    this.camera = { ...this.camera, zs: 1, x0 };
    this.emit();
  }

  clearChronograph(): void {
    this.chronographX0 = null;
  }

  /** Keeps a surviving track in place when the visible tracks change. */
  setLayout(layout: ScaleLayout): void {
    if (this.layout === layout) {
      return;
    }
    const previous = this.layout;
    this.layout = layout;
    const sameTracks =
      previous.bands.length === layout.bands.length &&
      previous.bands.every(
        (band, index) => band.trackId === layout.bands[index]?.trackId,
      );
    if (sameTracks || layout.bands.length === 0) {
      this.emit();
      return;
    }
    if (previous.bands.length === 0) {
      const centered = cameraCenteredOnNow(
        this.camera,
        this.nowMs,
        layout,
        this.viewport,
      );
      this.camera = { ...this.camera, x0: centered.x0 };
      this.emit();
      return;
    }
    const { camera, viewport } = this;
    const nextById = new Map(layout.bands.map((band) => [band.trackId, band]));
    let anchor: TrackBand | null = null;
    let nearest = Number.POSITIVE_INFINITY;
    for (const band of previous.bands) {
      if (!nextById.has(band.trackId)) {
        continue;
      }
      const distance =
        camera.x0 < band.contentLeft
          ? band.contentLeft - camera.x0
          : camera.x0 > band.contentRight
            ? camera.x0 - band.contentRight
            : 0;
      if (distance < nearest) {
        nearest = distance;
        anchor = band;
      }
    }
    const moved = anchor === null ? undefined : nextById.get(anchor.trackId);
    let x0 =
      anchor === null || moved === undefined
        ? camera.x0
        : camera.x0 + moved.contentLeft - anchor.contentLeft;

    if (this.chronographX0 !== null) {
      this.camera = { ...camera, zs: 1, x0: this.chronographX0 };
      this.emit();
      return;
    }
    const halfWidth = viewport.width / 2 / camera.zs;
    const margin = 12 / camera.zs;
    if (layout.contentMax - layout.contentMin + 2 * margin <= 2 * halfWidth) {
      x0 = (layout.contentMin + layout.contentMax) / 2;
    } else {
      x0 = Math.min(
        layout.contentMax + margin - halfWidth,
        Math.max(layout.contentMin - margin + halfWidth, x0),
      );
    }
    this.camera = { ...camera, x0 };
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

  resize(width: number, height: number, headerStrip: HeaderStrip): void {
    this.viewport = viewportFromSize(width, height, headerStrip);
    if (!this.sized) {
      this.camera = this.firstView(this.camera);
      this.sized = true;
    }
    if (this.chronographX0 !== null) {
      this.camera = { ...this.camera, zs: 1, x0: this.chronographX0 };
    }
    this.emit();
  }

  latchToNow(motion: LatchMotion): void {
    if (this.latch.kind !== "open") {
      return;
    }
    this.advanceLatch({
      kind: "activate",
      motion,
      offsetMs: this.camera.t0 - this.nowMs,
      restOffsetMs: this.restOffsetMs(),
      timeMs: performance.now(),
    });
    this.followLatch();
    this.syncGestureFromPointers();
  }

  releaseNow(): void {
    if (this.latch.kind === "open") {
      return;
    }
    this.advanceLatch({ kind: "escape" });
    this.syncGestureFromPointers();
  }

  dispose(): void {
    this.disposed = true;
    if (this.frame !== null) {
      cancelAnimationFrame(this.frame);
      this.frame = null;
    }
    this.listeners.clear();
    this.latchListeners.clear();
  }

  pointerDown(pointerId: number, x: number, y: number): void {
    if (this.layout.bands.length === 0) {
      return;
    }
    this.pointers.set(pointerId, { x, y });
    this.syncGestureFromPointers();
  }

  pointerMove(pointerId: number, x: number, y: number): void {
    const from = this.pointers.get(pointerId);
    if (from === undefined) {
      return;
    }
    this.pointers.set(pointerId, { x, y });
    this.applyActiveGesture({ dx: x - from.x, dy: y - from.y });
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
    if (this.layout.bands.length === 0) {
      return;
    }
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
    const timed =
      this.latch.kind === "open" ? next : { ...next, t0: this.camera.t0 };
    this.camera =
      this.chronographX0 === null
        ? timed
        : { ...timed, zs: 1, x0: this.chronographX0 };
  }

  private wheelPan(pan: WheelPan, cursor: ScreenPoint, timeMs: number): void {
    const travel = this.advanceLatch({
      kind: "wheel",
      dx: pan.dx,
      dy: pan.dy,
      timeMs,
    });
    this.moveCamera(
      cameraAfterWheelPan(
        this.camera,
        travel.dx,
        travel.dy,
        cursor,
        this.layout,
        this.viewport,
      ),
    );
  }

  private pointerPan(
    lock: PanLock,
    point: ScreenPoint,
    moved: PanTravel,
  ): void {
    this.moveCamera(cameraAfterPan(lock, point, this.camera, this.viewport));
    const held = this.latch.kind !== "open";
    const travel = this.advanceLatch({ kind: "drag", ...moved });
    if (held && this.latch.kind === "open") {
      const from = { x: point.x, y: point.y - travel.dy };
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

  private advanceLatch(event: LatchEvent): PanTravel {
    const before = this.latch.kind;
    const step = nextLatch(this.latch, event);
    this.latch = step.latch;
    if (step.latch.kind !== before) {
      for (const listener of this.latchListeners) {
        listener();
      }
    }
    return step.travel;
  }

  /** Puts the view where the latch holds it, and keeps a spring moving. */
  private followLatch(): void {
    const offsetMs = latchOffset(this.latch, performance.now());
    if (offsetMs === null) {
      return;
    }
    this.camera = { ...this.camera, t0: this.nowMs + offsetMs };
    if (this.latch.kind === "springing") {
      this.scheduleFrame();
    }
  }

  private syncGestureFromPointers(): void {
    if (this.layout.bands.length === 0) {
      this.pointers.clear();
    }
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
      this.advanceLatch({ kind: "dragStart" });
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

  private applyActiveGesture(travel: PanTravel): void {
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
      this.pointerPan(this.panLock, first, travel);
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
    this.advanceLatch({
      kind: "springTick",
      restOffsetMs: this.restOffsetMs(),
      timeMs: performance.now(),
    });
    this.followLatch();
    this.emit();
  }

  private restOffsetMs(): number {
    if (this.layout.bands.length === 0) {
      return Number.POSITIVE_INFINITY;
    }
    const fastest = Math.max(
      ...this.layout.bands.map((band) => pixelsPerMs(band.scale, this.camera)),
    );
    return SPRING_REST_PX / fastest;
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
