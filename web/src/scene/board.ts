import {
  defaultCycleAt,
  findCyclePlacement,
  findTrackRow,
  intervalFromMs,
  type MsInterval,
  moveCycleInterval,
  rangeFromDrag,
  resizeCycleInterval,
} from "../domain/cycle-geometry.ts";
import {
  scheduleHasTension,
  scheduleTension,
} from "../domain/schedule-tension.ts";
import type { WireTrackRow } from "../domain/tracks.ts";
import type { IntentBus } from "../intent/bus.ts";
import {
  formatCycleEndEndpoint,
  formatCycleEndpoint,
} from "../ui/cycle-endpoints.ts";
import { goalTitleLabel } from "../ui/labels.ts";
import {
  type CalendarPaintResult,
  type OccupantHit,
  paintCalendarLayer,
} from "./board-calendar.ts";
import { paintChronometerLayer } from "./board-chronometer.ts";
import {
  type CalendarOverlay,
  EMPTY_CALENDAR_OVERLAY,
  paintCalendarOverlay,
} from "./board-overlay.ts";
import {
  type BoardPaintInput,
  calendarPadLeft,
  cssHex,
  PAD_X,
  type PixiContainer,
  type PixiModule,
  trayBand,
} from "./board-paint-helpers.ts";
import { paintTrayLayer } from "./board-tray.ts";
import {
  type CalendarHitLayout,
  cycleEdgeAt,
  cycleHitAt,
  layoutCalendarHits,
  trackSpanAt,
} from "./calendar-hits.ts";
import {
  applyScrollDelta,
  type CalendarCamera,
  calendarMinColumnWidth,
  centeredTrackIndex,
  clampScaleFocus,
  defaultCalendarCamera,
  defaultMobileScaleFocus,
  isMobileCalendarViewport,
  jumpCameraToCycle,
  jumpCameraToNow,
  layoutCalendarTracks,
  panCalendarHorizontally,
  recenterScaleFocus,
  resetScaleFraming,
  rhythmHeightPx,
  scrollDeltaFromPixels,
  snapCameraToNearestTrack,
  TRACK_COMPRESSED_MIN_WIDTH_PX,
  type TrackColumnLayout,
  trackIndexAtX,
  tracksForCalendar,
  zoomScaleAt,
  zoomTimeAt,
} from "./projection.ts";
import {
  clampComponentScrollX,
  clampTrayScrollY,
  layoutTrayGraph,
  stackComponents,
  TRAY_PAD,
  type TrayGraphLayout,
  trayComponentIndexAt,
  trayContentHeight,
} from "./tray-layout.ts";

export type { BoardPaintInput } from "./board-paint-helpers.ts";

type Application = InstanceType<PixiModule["Application"]>;
type Container = PixiContainer;

const KEY_SCROLL_PX = 48;
const PAGE_SCROLL_FRACTION = 0.85;
const CLOCK_TICK_MS = 30_000;
const DRAG_THRESHOLD_PX = 5;
const GLIDE_MS = 280;
const WHEEL_ZOOM_SENSITIVITY = 0.0018;
const FOLLOWUP_POINTER_MS = 400;
const EMPTY_CLICK_CREATE_MS = 280;

type PointerSample = {
  readonly x: number;
  readonly y: number;
};

type DragAxis = "free" | "undecided" | "x" | "y";

type DragSession = {
  readonly pointerId: number;
  readonly startX: number;
  readonly startY: number;
  lastX: number;
  lastY: number;
  dragging: boolean;
  axis: DragAxis;
};

type TrayDragSession = {
  readonly pointerId: number;
  readonly startX: number;
  readonly startY: number;
  lastX: number;
  lastY: number;
  dragging: boolean;
  axis: DragAxis;
  readonly componentIndex: number | null;
};

type TrayGoalHit = {
  readonly goal: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
};

type BoardGesture =
  | {
      readonly kind: "goal";
      readonly pointerId: number;
      readonly goal: string;
      readonly startX: number;
      readonly startY: number;
      x: number;
      y: number;
      dragging: boolean;
    }
  | {
      readonly kind: "resize";
      readonly pointerId: number;
      readonly cycle: string;
      readonly track: string;
      readonly edge: "start" | "end";
      readonly startX: number;
      readonly startY: number;
      dragging: boolean;
    }
  | {
      readonly kind: "moveCycle";
      readonly pointerId: number;
      readonly cycle: string;
      readonly originTrack: string;
      readonly originStartMs: number;
      readonly grabMs: number;
      readonly startX: number;
      readonly startY: number;
      dragging: boolean;
    }
  | {
      readonly kind: "create";
      readonly pointerId: number;
      readonly track: string;
      readonly originMs: number;
      currentMs: number;
      readonly startX: number;
      readonly startY: number;
      dragging: boolean;
    };

type PinchSession = {
  readonly pointerA: number;
  readonly pointerB: number;
  lastDistance: number;
};

/**
 * Pixi calendar / chronometer leaf with backlog tray graph.
 * Scene graph stays imperative; Vue only owns the host element and inputs.
 */
export class PlanBoard {
  private pixi: PixiModule | null = null;
  private app: Application | null = null;
  private world: Container | null = null;
  private focusOpen = false;
  private overlayOpen = false;
  private trayDock: "top" | "bottom" = "bottom";
  private trayScrollY = 0;
  private readonly componentScrollX = new Map<number, number>();
  private lastPaint: BoardPaintInput | null = null;
  private lastTrayLayout: TrayGraphLayout | null = null;
  private lastColumns: readonly TrackColumnLayout[] = [];
  private hostObserver: ResizeObserver | null = null;
  private relayoutFrame = 0;
  private unsubJump: (() => void) | null = null;
  private unsubJumpCycle: (() => void) | null = null;
  private unsubDock: (() => void) | null = null;
  private clockTimer: ReturnType<typeof setInterval> | null = null;
  private camera: CalendarCamera = defaultCalendarCamera({
    nowMs: 0,
    trackCount: 0,
  });
  private cameraSeeded = false;
  private columnListener:
    | ((columns: readonly TrackColumnLayout[]) => void)
    | null = null;
  private drag: DragSession | null = null;
  private trayDrag: TrayDragSession | null = null;
  private gesture: BoardGesture | null = null;
  private pinch: PinchSession | null = null;
  private framedMobile = false;
  private mobileFrameKey = "";
  private mobileUserFocused = false;
  private nowTick: { readonly x: number; readonly y: number } | null = null;
  private trackSwitchHits: CalendarPaintResult["trackSwitchHits"] = [];
  private readonly pointers = new Map<number, PointerSample>();
  private glideFrame = 0;
  private didDrag = false;
  private ignoreSceneTap = false;
  private followupPhase:
    | "idle"
    | "armingClick"
    | "followupPointer"
    | "followupClick" = "idle";
  private swallowFollowupTimer = 0;
  private cycleHits: CalendarPaintResult["cycleHits"] = [];
  private occupantHits: readonly OccupantHit[] = [];
  private trayGoalHits: readonly TrayGoalHit[] = [];
  private calendarHits: CalendarHitLayout | null = null;
  private overlay: CalendarOverlay = EMPTY_CALENDAR_OVERLAY;
  private pendingCreateTimer = 0;
  private pendingCreate: {
    readonly track: string;
    readonly instantMs: number;
  } | null = null;

  private readonly onResize = (): void => {
    this.resize();
    const paint = this.lastPaint;
    if (paint === null) return;
    const width = Math.max(1, this.host.clientWidth);
    this.syncMobileFrame({
      paint,
      width,
      trackCount: tracksForCalendar(paint.tracks).length,
    });
    this.paint(paint);
  };

  private readonly onWheel = (event: WheelEvent): void => {
    if (this.focusOpen || this.overlayOpen) return;
    event.preventDefault();
    this.cancelGlide();
    const paint = this.lastPaint;
    if (paint === null) return;
    const width = Math.max(1, this.host.clientWidth);
    const height = Math.max(1, this.host.clientHeight);
    const tray = trayBand(this.trayDock, height);
    const localY = event.offsetY;
    const overTray = localY >= tray.top && localY <= tray.top + tray.height;

    if (overTray) {
      this.scrollTrayWheel({
        event,
        paint,
        trayWidth: width,
        trayHeight: tray.height,
      });
      this.paint(paint);
      return;
    }

    this.app?.canvas.focus();
    const zoomModifier = event.ctrlKey || event.metaKey;
    if (zoomModifier && event.shiftKey) {
      this.zoomScaleFromWheel({
        event,
        tracks: paint.tracks,
        viewportWidth: width,
      });
      this.paint(paint);
      return;
    }
    if (zoomModifier) {
      this.zoomTimeFromWheel({
        event,
        viewportWidth: width,
        viewportHeight: height,
      });
      this.paint(paint);
      return;
    }
    if (event.altKey) {
      this.zoomScaleFromWheel({
        event,
        tracks: paint.tracks,
        viewportWidth: width,
      });
      this.paint(paint);
      return;
    }

    if (event.shiftKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)) {
      const deltaX = event.shiftKey ? event.deltaY : event.deltaX;
      this.panHorizontally({
        deltaXPx: deltaX,
        tracks: paint.tracks,
        viewportWidth: width,
      });
      this.paint(paint);
      return;
    }
    this.scrollByPixels({
      deltaYPx: event.deltaY,
      tracks: paint.tracks,
      viewportWidth: width,
    });
    this.paint(paint);
  };

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (this.focusOpen || this.overlayOpen) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const target = event.target;
    if (target instanceof HTMLElement) {
      const tag = target.tagName;
      if (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        target.isContentEditable
      ) {
        return;
      }
    }
    this.cancelGlide();
    const paint = this.lastPaint;
    if (paint === null) return;
    const width = Math.max(1, this.host.clientWidth);
    const height = Math.max(1, this.host.clientHeight);
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const sign = event.key === "ArrowDown" ? 1 : -1;
      this.scrollByPixels({
        deltaYPx: sign * KEY_SCROLL_PX,
        tracks: paint.tracks,
        viewportWidth: width,
      });
      this.paint(paint);
      return;
    }
    if (event.key === "PageDown" || event.key === "PageUp") {
      event.preventDefault();
      const sign = event.key === "PageDown" ? 1 : -1;
      this.scrollByPixels({
        deltaYPx: sign * height * PAGE_SCROLL_FRACTION,
        tracks: paint.tracks,
        viewportWidth: width,
      });
      this.paint(paint);
      return;
    }
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      const sign = event.key === "ArrowRight" ? 1 : -1;
      this.panHorizontally({
        deltaXPx: sign * this.minColumnWidth(width, paint.tracks.length),
        tracks: paint.tracks,
        viewportWidth: width,
      });
      this.paint(paint);
      return;
    }
    if (event.key === "0" || event.key === "Home") {
      event.preventDefault();
      this.resetFraming(paint);
      this.paint(paint);
    }
  };

  private readonly onPointerDown = (event: PointerEvent): void => {
    if (this.focusOpen || this.overlayOpen) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    const paint = this.lastPaint;
    if (paint === null) return;
    const point = this.canvasPoint(event);
    const height = Math.max(1, this.host.clientHeight);
    const width = Math.max(1, this.host.clientWidth);
    const tray = trayBand(this.trayDock, height);
    const axis: DragAxis = event.pointerType === "touch" ? "undecided" : "free";
    this.cancelGlide();
    this.clearPendingCreate();
    this.didDrag = false;
    this.ignoreSceneTap = false;
    if (point.y >= tray.top && point.y <= tray.top + tray.height) {
      const trayHit = this.trayGoalAt(point.x, point.y);
      if (trayHit !== null) {
        this.capturePointer(event.pointerId);
        this.pointers.set(event.pointerId, point);
        this.gesture = {
          kind: "goal",
          pointerId: event.pointerId,
          goal: trayHit.goal,
          startX: point.x,
          startY: point.y,
          x: point.x,
          y: point.y,
          dragging: false,
        };
        this.drag = null;
        this.trayDrag = null;
        return;
      }
      this.capturePointer(event.pointerId);
      this.trayDrag = {
        pointerId: event.pointerId,
        startX: point.x,
        startY: point.y,
        lastX: point.x,
        lastY: point.y,
        dragging: false,
        axis,
        componentIndex: this.trayComponentAt({
          paint,
          x: point.x,
          y: point.y,
          trayWidth: width,
          trayTop: tray.top,
          trayHeight: tray.height,
        }),
      };
      return;
    }
    this.capturePointer(event.pointerId);
    this.pointers.set(event.pointerId, point);
    if (this.pointers.size >= 2) {
      this.beginPinch();
      this.drag = null;
      this.gesture = null;
      this.overlay = EMPTY_CALENDAR_OVERLAY;
      this.didDrag = true;
      return;
    }
    this.beginCalendarGesture({
      event,
      point,
      paint,
      axis,
    });
  };

  private readonly onPointerMove = (event: PointerEvent): void => {
    if (this.focusOpen || this.overlayOpen) return;
    const paint = this.lastPaint;
    if (paint === null) return;
    const point = this.canvasPoint(event);
    const width = Math.max(1, this.host.clientWidth);
    const height = Math.max(1, this.host.clientHeight);
    const trayDrag = this.trayDrag;
    if (trayDrag !== null && trayDrag.pointerId === event.pointerId) {
      this.moveTrayDrag({
        drag: trayDrag,
        point,
        paint,
        trayWidth: width,
        viewportHeight: height,
      });
      return;
    }
    if (!this.pointers.has(event.pointerId)) return;
    this.pointers.set(event.pointerId, point);
    if (this.pinch !== null) {
      this.updatePinch({
        viewportWidth: width,
        viewportHeight: height,
      });
      this.paint(paint);
      return;
    }
    const gesture = this.gesture;
    if (gesture !== null && gesture.pointerId === event.pointerId) {
      this.updateDirectGesture({
        gesture,
        point,
        paint,
      });
      return;
    }
    const drag = this.drag;
    if (drag === null || drag.pointerId !== event.pointerId) return;
    const dx = point.x - drag.lastX;
    const dy = point.y - drag.lastY;
    const traveled = Math.hypot(point.x - drag.startX, point.y - drag.startY);
    if (!drag.dragging && traveled < DRAG_THRESHOLD_PX) return;
    drag.dragging = true;
    this.didDrag = true;
    if (drag.axis === "undecided") {
      const totalX = Math.abs(point.x - drag.startX);
      const totalY = Math.abs(point.y - drag.startY);
      drag.axis = totalX > totalY ? "x" : "y";
    }
    drag.lastX = point.x;
    drag.lastY = point.y;
    if (drag.axis !== "y") {
      this.panHorizontally({
        deltaXPx: -dx,
        tracks: paint.tracks,
        viewportWidth: width,
      });
    }
    if (drag.axis !== "x") {
      this.scrollByPixels({
        deltaYPx: -dy,
        tracks: paint.tracks,
        viewportWidth: width,
      });
    }
    this.paint(paint);
  };

  private readonly onPointerUp = (event: PointerEvent): void => {
    const paint = this.lastPaint;
    const point = this.canvasPoint(event);
    this.releasePointer(event.pointerId);
    this.pointers.delete(event.pointerId);
    if (this.pinch !== null) {
      if (
        event.pointerId === this.pinch.pointerA ||
        event.pointerId === this.pinch.pointerB
      ) {
        this.pinch = null;
      }
    }
    if (this.trayDrag !== null && this.trayDrag.pointerId === event.pointerId) {
      this.trayDrag = null;
    }
    if (this.gesture !== null && this.gesture.pointerId === event.pointerId) {
      if (paint !== null) this.finishDirectGesture(paint, point);
      this.gesture = null;
      this.overlay = EMPTY_CALENDAR_OVERLAY;
      if (paint !== null) this.paint(paint);
    }
    if (this.drag !== null && this.drag.pointerId === event.pointerId) {
      const drag = this.drag;
      this.drag = null;
      if (paint !== null && !drag.dragging) {
        if (this.hitNowTick(point)) {
          this.glideToNow();
        } else {
          const switchIndex = this.trackSwitchIndexAt(point);
          if (switchIndex !== null) {
            this.selectMobileTrack(switchIndex);
          } else {
            this.tryCreateOnEmptyClick({
              x: drag.startX,
              y: drag.startY,
            });
          }
        }
      }
      const horizontal =
        drag.axis === "x" ||
        (drag.axis === "free" &&
          Math.abs(drag.lastX - drag.startX) >
            Math.abs(drag.lastY - drag.startY));
      if (
        paint !== null &&
        drag.dragging &&
        horizontal &&
        isMobileCalendarViewport(Math.max(1, this.host.clientWidth))
      ) {
        this.snapMobileTrack(paint);
        this.mobileUserFocused = true;
        this.paint(paint);
      }
    }
    if (this.pointers.size < 2) this.pinch = null;
  };

  private readonly onDoubleClick = (event: MouseEvent): void => {
    if (this.focusOpen || this.overlayOpen) return;
    this.cancelGlide();
    const paint = this.lastPaint;
    if (paint === null) return;
    const height = Math.max(1, this.host.clientHeight);
    const tray = trayBand(this.trayDock, height);
    if (event.offsetY >= tray.top && event.offsetY <= tray.top + tray.height) {
      return;
    }
    for (const hit of this.cycleHits) {
      if (
        event.offsetX >= hit.x &&
        event.offsetX <= hit.x + hit.width &&
        event.offsetY >= hit.y &&
        event.offsetY <= hit.y + hit.height
      ) {
        return;
      }
    }
    event.preventDefault();
    this.clearPendingCreate();
    this.resetFraming(paint);
    this.paint(paint);
  };

  constructor(
    private readonly host: HTMLElement,
    private readonly bus: IntentBus,
  ) {}

  async mount(): Promise<void> {
    if (this.app !== null) return;
    const pixi = await import("pixi.js");
    this.pixi = pixi;
    this.world = new pixi.Container();
    const app = new pixi.Application();
    await app.init({
      backgroundAlpha: 0,
      antialias: true,
      resolution: Math.min(window.devicePixelRatio || 1, 2),
      autoDensity: true,
    });
    this.app = app;
    this.host.append(app.canvas);
    app.canvas.classList.add("plan-board-canvas");
    app.canvas.setAttribute(
      "aria-label",
      this.focusOpen ? "Focus chronometer" : "Plan calendar",
    );
    app.canvas.setAttribute("tabindex", "0");
    app.canvas.style.touchAction = "none";
    this.host.style.touchAction = "none";
    this.clockTimer = setInterval(() => {
      this.tickClock();
    }, CLOCK_TICK_MS);
    document.addEventListener("visibilitychange", this.onVisibility);
    app.stage.addChild(this.world);
    app.canvas.addEventListener("wheel", this.onWheel, { passive: false });
    window.addEventListener("keydown", this.onKeyDown);
    app.canvas.addEventListener("pointerdown", this.onPointerDown);
    app.canvas.addEventListener("lostpointercapture", this.onPointerUp);
    window.addEventListener("pointermove", this.onPointerMove);
    window.addEventListener("pointerup", this.onPointerUp);
    window.addEventListener("pointercancel", this.onPointerUp);
    app.canvas.addEventListener("dblclick", this.onDoubleClick);
    window.addEventListener("pointerdown", this.onFollowupPointerDown, true);
    window.addEventListener("click", this.onFollowupClick, true);
    this.unsubJump = this.bus.subscribe({
      kind: "jumpToNow",
      listener: () => {
        if (this.lastPaint === null) return;
        this.cancelGlide();
        this.camera = jumpCameraToNow({
          camera: this.camera,
          nowMs: this.lastPaint.nowMs,
        });
        this.paint(this.lastPaint);
      },
    });
    this.unsubJumpCycle = this.bus.subscribe({
      kind: "jumpToCycle",
      listener: (intent) => {
        const paint = this.lastPaint;
        if (paint === null) return;
        this.cancelGlide();
        const next = jumpCameraToCycle({
          camera: this.camera,
          tracks: paint.tracks,
          cycle: intent.cycle,
          viewportWidth: Math.max(1, this.host.clientWidth),
          padLeft: calendarPadLeft(Math.max(1, this.host.clientWidth)),
          padRight: PAD_X,
          minColumnWidth: this.minColumnWidth(
            Math.max(1, this.host.clientWidth),
            paint.tracks.length,
          ),
          compressedMinWidth: TRACK_COMPRESSED_MIN_WIDTH_PX,
        });
        if (next === null) return;
        this.camera = next;
        this.paint(paint);
      },
    });
    this.unsubDock = this.bus.subscribe({
      kind: "trayDock",
      listener: (intent) => {
        this.trayDock = intent.dock;
        this.trayScrollY = 0;
        if (this.lastPaint !== null) this.paint(this.lastPaint);
      },
    });
    window.addEventListener("resize", this.onResize);
    this.hostObserver = new ResizeObserver(() => {
      this.onResize();
    });
    this.hostObserver.observe(this.host);
    this.resize();
    this.syncTicker();
  }

  setOverlayOpen(open: boolean): void {
    this.overlayOpen = open;
    if (open) {
      this.drag = null;
      this.trayDrag = null;
      this.pinch = null;
      this.pointers.clear();
      this.cancelGlide();
    }
    const canvas = this.app?.canvas;
    if (canvas !== undefined) {
      canvas.style.pointerEvents = open ? "none" : "auto";
    }
    this.syncTicker();
  }

  setFocusOpen(open: boolean): void {
    this.focusOpen = open;
    const canvas = this.app?.canvas;
    if (canvas !== undefined) {
      canvas.setAttribute(
        "aria-label",
        open ? "Focus chronometer" : "Plan calendar",
      );
    }
    this.scheduleRelayout();
  }

  ensureGoalVisible(goal: string): void {
    const paint = this.lastPaint;
    const layout = this.lastTrayLayout;
    if (paint === null || layout === null) return;
    const height = Math.max(1, this.host.clientHeight);
    const width = Math.max(1, this.host.clientWidth);
    const tray = trayBand(this.trayDock, height);
    const rects = stackComponents({
      components: layout.components,
      dock: this.trayDock,
      trayTop: tray.top,
      trayHeight: tray.height,
      scrollY: this.trayScrollY,
      scrollXByComponent: this.componentScrollX,
      trayWidth: width,
    });
    const rect = rects.find((row) => row.goal === goal);
    if (rect === undefined) return;
    const trayBottom = tray.top + tray.height;
    let nextScroll = this.trayScrollY;
    if (rect.y < tray.top + TRAY_PAD) {
      const delta = tray.top + TRAY_PAD - rect.y;
      nextScroll =
        this.trayDock === "bottom"
          ? this.trayScrollY - delta
          : this.trayScrollY + delta;
    } else if (rect.y + rect.height > trayBottom - TRAY_PAD) {
      const delta = rect.y + rect.height - (trayBottom - TRAY_PAD);
      nextScroll =
        this.trayDock === "bottom"
          ? this.trayScrollY + delta
          : this.trayScrollY - delta;
    }
    this.trayScrollY = clampTrayScrollY({
      scrollY: nextScroll,
      contentHeight: trayContentHeight({
        components: layout.components,
        trayWidth: width,
      }),
      trayHeight: tray.height,
    });
    this.paint(paint);
  }

  scheduleRelayout(): void {
    if (this.relayoutFrame !== 0) cancelAnimationFrame(this.relayoutFrame);
    this.relayoutFrame = requestAnimationFrame(() => {
      this.relayoutFrame = requestAnimationFrame(() => {
        this.relayoutFrame = 0;
        this.onResize();
      });
    });
  }

  setColumnListener(
    listener: ((columns: readonly TrackColumnLayout[]) => void) | null,
  ): void {
    this.columnListener = listener;
    this.emitColumns();
  }

  paint(input: BoardPaintInput): void {
    this.lastPaint = input;
    const calendarTracks = tracksForCalendar(input.tracks);
    const app = this.app;
    const pixi = this.pixi;
    const world = this.world;
    if (app !== null) this.resize();
    const seedWidth = Math.max(1, this.host.clientWidth);
    if (!this.cameraSeeded) {
      this.camera = defaultCalendarCamera({
        nowMs: input.nowMs,
        trackCount: calendarTracks.length,
      });
      this.cameraSeeded = true;
    } else {
      this.camera = {
        viewedInstantMs: this.camera.viewedInstantMs,
        trackOriginX: this.camera.trackOriginX,
        timeZoom: this.camera.timeZoom,
        scaleZoom: this.camera.scaleZoom,
        scaleFocus: clampScaleFocus({
          scaleFocus: this.camera.scaleFocus,
          trackCount: calendarTracks.length,
        }),
      };
    }
    this.syncMobileFrame({
      paint: input,
      width: seedWidth,
      trackCount: calendarTracks.length,
    });
    if (app === null || pixi === null || world === null) {
      this.emitColumns();
      return;
    }
    const removed = world.removeChildren();
    for (const child of removed) {
      child.destroy({ children: true });
    }
    const width = Math.max(1, this.host.clientWidth);
    const height = Math.max(1, this.host.clientHeight);
    const ground = cssHex("--wt-ground");
    const ink = cssHex("--wt-ink");
    const marigold = cssHex("--wt-marigold");
    const quiet = cssHex("--wt-quiet");
    const surface = cssHex("--wt-surface");
    const urgency = cssHex("--wt-urgency");
    const field = new pixi.Graphics()
      .rect(0, 0, width, height)
      .fill({ color: ground });
    world.addChild(field);

    if (this.focusOpen) {
      this.lastTrayLayout = null;
      this.trayGoalHits = [];
      this.occupantHits = [];
      this.calendarHits = null;
      paintChronometerLayer({
        pixi,
        world,
        paint: input,
        width,
        height,
        ink,
        marigold,
        quiet,
        surface,
      });
      this.nowTick = null;
      this.trackSwitchHits = [];
      this.emitColumns();
      return;
    }

    const tray = trayBand(this.trayDock, height);
    const calendarTop = this.trayDock === "top" ? tray.height : 0;
    const calendarHeight = Math.max(1, height - tray.height);

    const painted = paintCalendarLayer({
      camera: this.camera,
      bus: this.bus,
      pixi,
      world,
      paint: input,
      width,
      calendarTop,
      calendarHeight,
      ink,
      marigold,
      quiet,
      surface,
      urgency,
      onNowTick: () => {
        this.glideToNow();
      },
      onTrackSelect: (index) => {
        this.selectMobileTrack(index);
      },
      onCycleActivate: (cycle, ended) => {
        if (ended) {
          this.bus.publish({ kind: "openCycleReview", cycle });
          return;
        }
        this.bus.publish({ kind: "inspectCycle", cycle });
      },
      onSceneActivate: () => {
        this.armFollowupPointerSwallow();
      },
      didDrag: () => this.didDrag || this.ignoreSceneTap,
      ground,
    });
    this.camera = painted.camera;
    this.cycleHits = painted.cycleHits;
    this.lastColumns = painted.columns;
    this.nowTick = painted.nowTick;
    this.trackSwitchHits = painted.trackSwitchHits;
    this.occupantHits = painted.occupantHits;
    this.calendarHits = layoutCalendarHits({
      tracks: input.tracks,
      camera: this.camera,
      width,
      calendarTop,
      calendarHeight,
      nowMs: input.nowMs,
    });
    paintCalendarOverlay({
      pixi,
      world,
      layout: this.calendarHits,
      overlay: this.overlay,
      marigold,
      urgency,
      surface,
      ink,
      width,
    });

    const trayPaint = paintTrayLayer({
      trayDock: this.trayDock,
      trayScrollY: this.trayScrollY,
      componentScrollX: this.componentScrollX,
      bus: this.bus,
      pixi,
      world,
      paint: input,
      width,
      trayTop: tray.top,
      trayHeight: tray.height,
      ink,
      marigold,
      quiet,
      surface,
      didDrag: () => this.didDrag,
    });
    this.trayScrollY = trayPaint.trayScrollY;
    this.lastTrayLayout = trayPaint.lastTrayLayout;
    this.trayGoalHits = trayPaint.goalHits;
    if (this.overlay.trayDrop) {
      const trayWash = new pixi.Graphics()
        .rect(0, tray.top, width, tray.height)
        .stroke({ width: 2, color: marigold, alpha: 0.85 });
      world.addChild(trayWash);
    }
    this.publishMobileFrame({
      width,
      tracks: calendarTracks.length,
      columns: painted.columns,
      scaleLabel: painted.scaleLabel,
      leftPeek: painted.leftPeek,
      rightPeek: painted.rightPeek,
      pagerDotXs: painted.pagerDotXs,
    });
    this.emitColumns();
  }

  private emitColumns(): void {
    const listener = this.columnListener;
    if (listener === null) return;
    listener(this.lastColumns);
  }

  private trackColumns(): readonly TrackColumnLayout[] {
    const paint = this.lastPaint;
    if (paint === null) return [];
    const width = Math.max(1, this.host.clientWidth);
    return layoutCalendarTracks({
      tracks: paint.tracks,
      camera: this.camera,
      viewportWidth: width,
      padLeft: calendarPadLeft(width),
      padRight: PAD_X,
      minColumnWidth: this.minColumnWidth(width, paint.tracks.length),
      compressedMinWidth: TRACK_COMPRESSED_MIN_WIDTH_PX,
    }).columns;
  }

  private scrollTrayWheel(input: {
    readonly event: WheelEvent;
    readonly paint: BoardPaintInput;
    readonly trayWidth: number;
    readonly trayHeight: number;
  }): void {
    const layout =
      this.lastTrayLayout ??
      layoutTrayGraph({
        goals: input.paint.goals,
        parents: input.paint.parents,
        blocks: input.paint.blocks,
        schedule: input.paint.schedule,
      });
    if (
      input.event.shiftKey ||
      Math.abs(input.event.deltaX) > Math.abs(input.event.deltaY)
    ) {
      const deltaX = input.event.shiftKey
        ? input.event.deltaY
        : input.event.deltaX;
      const localY = input.event.offsetY;
      const tray = trayBand(this.trayDock, Math.max(1, this.host.clientHeight));
      const componentIndex = trayComponentIndexAt({
        components: layout.components,
        dock: this.trayDock,
        trayTop: tray.top,
        trayHeight: tray.height,
        scrollY: this.trayScrollY,
        scrollXByComponent: this.componentScrollX,
        trayWidth: input.trayWidth,
        x: input.event.offsetX,
        y: localY,
      });
      if (componentIndex === null) return;
      const component = layout.components[componentIndex];
      if (component === undefined) return;
      const next = clampComponentScrollX({
        scrollX: (this.componentScrollX.get(componentIndex) ?? 0) + deltaX,
        component,
        trayWidth: input.trayWidth,
      });
      this.componentScrollX.set(componentIndex, next);
      return;
    }
    this.trayScrollY = clampTrayScrollY({
      scrollY: this.trayScrollY + input.event.deltaY,
      contentHeight: trayContentHeight({
        components: layout.components,
        trayWidth: input.trayWidth,
      }),
      trayHeight: input.trayHeight,
    });
  }

  private scrollByPixels(input: {
    readonly deltaYPx: number;
    readonly tracks: readonly WireTrackRow[];
    readonly viewportWidth: number;
  }): void {
    const layout = layoutCalendarTracks({
      tracks: input.tracks,
      camera: this.camera,
      viewportWidth: input.viewportWidth,
      padLeft: calendarPadLeft(input.viewportWidth),
      padRight: PAD_X,
      minColumnWidth: this.minColumnWidth(
        input.viewportWidth,
        input.tracks.length,
      ),
      compressedMinWidth: TRACK_COMPRESSED_MIN_WIDTH_PX,
    });
    const centerIndex = centeredTrackIndex({
      columns: layout.columns,
      viewportWidth: input.viewportWidth,
      padLeft: calendarPadLeft(input.viewportWidth),
      padRight: PAD_X,
    });
    const centered = layout.columns[centerIndex];
    const weekPxPerMs =
      rhythmHeightPx(this.camera.timeZoom) / (7 * 24 * 60 * 60 * 1000);
    const centeredPxPerMs =
      centered === undefined ? weekPxPerMs : centered.scale.pxPerMs;
    const delta = scrollDeltaFromPixels({
      deltaYPx: input.deltaYPx,
      centeredPxPerMs,
    });
    this.camera = applyScrollDelta({
      camera: layout.camera,
      delta,
    });
  }

  private panHorizontally(input: {
    readonly deltaXPx: number;
    readonly tracks: readonly WireTrackRow[];
    readonly viewportWidth: number;
  }): void {
    this.camera = panCalendarHorizontally({
      camera: this.camera,
      tracks: input.tracks,
      viewportWidth: input.viewportWidth,
      deltaXPx: input.deltaXPx,
      padLeft: calendarPadLeft(input.viewportWidth),
      padRight: PAD_X,
      minColumnWidth: this.minColumnWidth(
        input.viewportWidth,
        input.tracks.length,
      ),
      compressedMinWidth: TRACK_COMPRESSED_MIN_WIDTH_PX,
    });
  }

  private zoomTimeFromWheel(input: {
    readonly event: WheelEvent;
    readonly viewportWidth: number;
    readonly viewportHeight: number;
  }): void {
    const tray = trayBand(this.trayDock, input.viewportHeight);
    const calendarTop = this.trayDock === "top" ? tray.height : 0;
    const calendarHeight = Math.max(1, input.viewportHeight - tray.height);
    const alignY = calendarTop + calendarHeight / 2;
    const columns = this.trackColumns();
    const hoverIndex = trackIndexAtX({
      columns,
      x: input.event.offsetX,
    });
    const hovered = columns[hoverIndex];
    const weekPxPerMs =
      rhythmHeightPx(this.camera.timeZoom) / (7 * 24 * 60 * 60 * 1000);
    const pxPerMs = hovered === undefined ? weekPxPerMs : hovered.scale.pxPerMs;
    const factor = Math.exp(-input.event.deltaY * WHEEL_ZOOM_SENSITIVITY);
    this.camera = zoomTimeAt({
      camera: this.camera,
      factor,
      cursorY: input.event.offsetY,
      alignY,
      pxPerMs,
    });
  }

  private zoomScaleFromWheel(input: {
    readonly event: WheelEvent;
    readonly tracks: readonly WireTrackRow[];
    readonly viewportWidth: number;
  }): void {
    const tracks = tracksForCalendar(input.tracks);
    const columns = this.trackColumns();
    const focusIndex = trackIndexAtX({
      columns,
      x: input.event.offsetX,
    });
    const factor = Math.exp(-input.event.deltaY * WHEEL_ZOOM_SENSITIVITY);
    this.camera = zoomScaleAt({
      camera: this.camera,
      factor,
      focusIndex,
      trackCount: tracks.length,
    });
    this.camera = recenterScaleFocus({
      camera: this.camera,
      tracks: input.tracks,
      viewportWidth: input.viewportWidth,
      padLeft: calendarPadLeft(input.viewportWidth),
      padRight: PAD_X,
      minColumnWidth: this.minColumnWidth(
        input.viewportWidth,
        input.tracks.length,
      ),
      compressedMinWidth: TRACK_COMPRESSED_MIN_WIDTH_PX,
    });
  }

  private canFrameMobile(viewportWidth: number, trackCount: number): boolean {
    return (
      isMobileCalendarViewport(viewportWidth) &&
      viewportWidth >= 320 &&
      trackCount > 1
    );
  }

  private minColumnWidth(viewportWidth: number, trackCount: number): number {
    return calendarMinColumnWidth({
      viewportWidth,
      padLeft: calendarPadLeft(viewportWidth),
      padRight: PAD_X,
      trackCount,
    });
  }

  private framedMobileCamera(
    paint: BoardPaintInput,
    viewportWidth: number,
  ): CalendarCamera {
    const scaleFocus = Number.isInteger(this.camera.scaleFocus)
      ? this.camera.scaleFocus
      : Math.floor(this.camera.scaleFocus);
    return recenterScaleFocus({
      camera: {
        viewedInstantMs: this.camera.viewedInstantMs,
        trackOriginX: this.camera.trackOriginX,
        timeZoom: this.camera.timeZoom,
        scaleZoom: this.camera.scaleZoom,
        scaleFocus,
      },
      tracks: paint.tracks,
      viewportWidth,
      padLeft: calendarPadLeft(viewportWidth),
      padRight: PAD_X,
      minColumnWidth: this.minColumnWidth(viewportWidth, paint.tracks.length),
      compressedMinWidth: TRACK_COMPRESSED_MIN_WIDTH_PX,
    });
  }

  private syncMobileFrame(input: {
    readonly paint: BoardPaintInput;
    readonly width: number;
    readonly trackCount: number;
  }): void {
    if (!this.canFrameMobile(input.width, input.trackCount)) {
      if (!isMobileCalendarViewport(input.width)) {
        this.framedMobile = false;
        this.mobileFrameKey = "";
      }
      return;
    }
    const key = `${String(input.width)}:${String(input.trackCount)}`;
    if (this.framedMobile && this.mobileFrameKey === key) return;
    if (!this.mobileUserFocused) {
      this.camera = {
        viewedInstantMs: this.camera.viewedInstantMs,
        trackOriginX: this.camera.trackOriginX,
        timeZoom: this.camera.timeZoom,
        scaleZoom: this.camera.scaleZoom,
        scaleFocus: defaultMobileScaleFocus(input.trackCount),
      };
    }
    this.camera = this.framedMobileCamera(input.paint, input.width);
    this.framedMobile = true;
    this.mobileFrameKey = key;
  }

  private selectMobileTrack(index: number): void {
    const paint = this.lastPaint;
    if (paint === null) return;
    const width = Math.max(1, this.host.clientWidth);
    this.camera = recenterScaleFocus({
      camera: {
        viewedInstantMs: this.camera.viewedInstantMs,
        trackOriginX: this.camera.trackOriginX,
        timeZoom: this.camera.timeZoom,
        scaleZoom: this.camera.scaleZoom,
        scaleFocus: index,
      },
      tracks: paint.tracks,
      viewportWidth: width,
      padLeft: calendarPadLeft(width),
      padRight: PAD_X,
      minColumnWidth: this.minColumnWidth(width, paint.tracks.length),
      compressedMinWidth: TRACK_COMPRESSED_MIN_WIDTH_PX,
    });
    this.mobileUserFocused = true;
    this.paint(paint);
  }

  private hitNowTick(point: PointerSample): boolean {
    const tick = this.nowTick;
    if (tick === null) return false;
    return Math.abs(point.x - tick.x) <= 16 && Math.abs(point.y - tick.y) <= 16;
  }

  private trackSwitchIndexAt(point: PointerSample): number | null {
    for (const hit of this.trackSwitchHits) {
      if (
        point.x >= hit.x &&
        point.x <= hit.x + hit.width &&
        point.y >= hit.y &&
        point.y <= hit.y + hit.height
      ) {
        return hit.index;
      }
    }
    return null;
  }

  private snapMobileTrack(paint: BoardPaintInput): void {
    const width = Math.max(1, this.host.clientWidth);
    this.camera = snapCameraToNearestTrack({
      camera: this.camera,
      tracks: paint.tracks,
      viewportWidth: width,
      padLeft: calendarPadLeft(width),
      padRight: PAD_X,
      minColumnWidth: this.minColumnWidth(width, paint.tracks.length),
      compressedMinWidth: TRACK_COMPRESSED_MIN_WIDTH_PX,
    });
  }

  private publishMobileFrame(input: {
    readonly width: number;
    readonly tracks: number;
    readonly columns: readonly TrackColumnLayout[];
    readonly scaleLabel: string;
    readonly leftPeek: string;
    readonly rightPeek: string;
    readonly pagerDotXs: readonly number[];
  }): void {
    const mobile = isMobileCalendarViewport(input.width);
    this.host.dataset.mobileLayout = mobile ? "true" : "false";
    this.host.dataset.trackCount = String(input.tracks);
    const focus = centeredTrackIndex({
      columns: input.columns,
      viewportWidth: input.width,
      padLeft: calendarPadLeft(input.width),
      padRight: PAD_X,
    });
    const focused = input.columns[focus];
    this.host.dataset.scaleFocus = String(focus);
    this.host.dataset.scaleLabel = input.scaleLabel;
    this.host.dataset.leftPeek = input.leftPeek;
    this.host.dataset.rightPeek = input.rightPeek;
    this.host.dataset.pagerDots = String(input.pagerDotXs.length);
    this.host.dataset.pagerDotXs = input.pagerDotXs
      .map((x) => String(Math.round(x)))
      .join(",");
    this.host.dataset.focusedTrackX =
      focused === undefined ? "0" : String(Math.round(focused.x));
    this.host.dataset.focusedTrackRight =
      focused === undefined
        ? "0"
        : String(Math.round(focused.x + focused.width));
    const tick = this.nowTick;
    this.host.dataset.nowTick = tick === null ? "" : "true";
    this.host.dataset.nowTickX =
      tick === null ? "" : String(Math.round(tick.x));
    this.host.dataset.nowTickY =
      tick === null ? "" : String(Math.round(tick.y));
    this.host.dataset.focusedTrackWidth =
      focused === undefined ? "0" : String(Math.round(focused.width));
    this.host.dataset.timeZoom = String(this.camera.timeZoom);
    this.host.dataset.viewedInstant = String(
      Math.round(this.camera.viewedInstantMs),
    );
    this.host.dataset.trayComponentScroll = this.trayComponentScrollDataset();
  }

  private trayComponentScrollDataset(): string {
    const parts: string[] = [];
    for (const [index, scrollX] of this.componentScrollX) {
      parts.push(`${index}:${Math.round(scrollX)}`);
    }
    return parts.join(",");
  }

  private trayComponentAt(input: {
    readonly paint: BoardPaintInput;
    readonly x: number;
    readonly y: number;
    readonly trayWidth: number;
    readonly trayTop: number;
    readonly trayHeight: number;
  }): number | null {
    const layout =
      this.lastTrayLayout ??
      layoutTrayGraph({
        goals: input.paint.goals,
        parents: input.paint.parents,
        blocks: input.paint.blocks,
        schedule: input.paint.schedule,
      });
    return trayComponentIndexAt({
      components: layout.components,
      dock: this.trayDock,
      trayTop: input.trayTop,
      trayHeight: input.trayHeight,
      scrollY: this.trayScrollY,
      scrollXByComponent: this.componentScrollX,
      trayWidth: input.trayWidth,
      x: input.x,
      y: input.y,
    });
  }

  private moveTrayDrag(input: {
    readonly drag: TrayDragSession;
    readonly point: PointerSample;
    readonly paint: BoardPaintInput;
    readonly trayWidth: number;
    readonly viewportHeight: number;
  }): void {
    const drag = input.drag;
    const dx = input.point.x - drag.lastX;
    const dy = input.point.y - drag.lastY;
    const traveled = Math.hypot(
      input.point.x - drag.startX,
      input.point.y - drag.startY,
    );
    if (!drag.dragging && traveled < DRAG_THRESHOLD_PX) return;
    drag.dragging = true;
    this.didDrag = true;
    if (drag.axis === "undecided") {
      const totalX = Math.abs(input.point.x - drag.startX);
      const totalY = Math.abs(input.point.y - drag.startY);
      drag.axis = totalX > totalY ? "x" : "y";
    }
    drag.lastX = input.point.x;
    drag.lastY = input.point.y;
    const layout =
      this.lastTrayLayout ??
      layoutTrayGraph({
        goals: input.paint.goals,
        parents: input.paint.parents,
        blocks: input.paint.blocks,
        schedule: input.paint.schedule,
      });
    if (drag.axis !== "y" && drag.componentIndex !== null) {
      const componentIndex = drag.componentIndex;
      const component = layout.components[componentIndex];
      if (component !== undefined) {
        const next = clampComponentScrollX({
          scrollX: (this.componentScrollX.get(componentIndex) ?? 0) - dx,
          component,
          trayWidth: input.trayWidth,
        });
        this.componentScrollX.set(componentIndex, next);
      }
    }
    if (drag.axis !== "x") {
      const tray = trayBand(this.trayDock, input.viewportHeight);
      const signed = this.trayDock === "bottom" ? -dy : dy;
      this.trayScrollY = clampTrayScrollY({
        scrollY: this.trayScrollY + signed,
        contentHeight: trayContentHeight({
          components: layout.components,
          trayWidth: input.trayWidth,
        }),
        trayHeight: tray.height,
      });
    }
    this.paint(input.paint);
  }

  private beginPinch(): void {
    const ids = [...this.pointers.keys()];
    const pointerA = ids[0];
    const pointerB = ids[1];
    if (pointerA === undefined || pointerB === undefined) return;
    const a = this.pointers.get(pointerA);
    const b = this.pointers.get(pointerB);
    if (a === undefined || b === undefined) return;
    this.pinch = {
      pointerA,
      pointerB,
      lastDistance: Math.hypot(b.x - a.x, b.y - a.y),
    };
  }

  private updatePinch(input: {
    readonly viewportWidth: number;
    readonly viewportHeight: number;
  }): void {
    const pinch = this.pinch;
    if (pinch === null) return;
    const a = this.pointers.get(pinch.pointerA);
    const b = this.pointers.get(pinch.pointerB);
    if (a === undefined || b === undefined) return;
    const distance = Math.hypot(b.x - a.x, b.y - a.y);
    const midY = (a.y + b.y) / 2;
    if (pinch.lastDistance <= 0 || distance <= 0) {
      pinch.lastDistance = distance;
      return;
    }
    const tray = trayBand(this.trayDock, input.viewportHeight);
    const calendarTop = this.trayDock === "top" ? tray.height : 0;
    const calendarHeight = Math.max(1, input.viewportHeight - tray.height);
    const alignY = calendarTop + calendarHeight / 2;
    const columns = this.lastColumns;
    const centerIndex = centeredTrackIndex({
      columns,
      viewportWidth: input.viewportWidth,
      padLeft: calendarPadLeft(input.viewportWidth),
      padRight: PAD_X,
    });
    const centered = columns[centerIndex];
    const weekPxPerMs =
      rhythmHeightPx(this.camera.timeZoom) / (7 * 24 * 60 * 60 * 1000);
    const pxPerMs =
      centered === undefined ? weekPxPerMs : centered.scale.pxPerMs;
    this.camera = zoomTimeAt({
      camera: this.camera,
      factor: distance / pinch.lastDistance,
      cursorY: midY,
      alignY,
      pxPerMs,
    });
    pinch.lastDistance = distance;
  }

  private readonly onFollowupPointerDown = (event: PointerEvent): void => {
    if (this.followupPhase !== "followupPointer") return;
    if (!this.eventTargetsCanvas(event.target)) {
      this.clearFollowupPointerSwallow();
      return;
    }
    this.followupPhase = "followupClick";
    event.preventDefault();
    event.stopPropagation();
  };

  private readonly onFollowupClick = (event: MouseEvent): void => {
    if (this.followupPhase === "armingClick") {
      this.followupPhase = "followupPointer";
      return;
    }
    if (this.followupPhase !== "followupClick") return;
    if (!this.eventTargetsCanvas(event.target)) {
      this.clearFollowupPointerSwallow();
      return;
    }
    this.clearFollowupPointerSwallow();
    event.preventDefault();
    event.stopPropagation();
  };

  private eventTargetsCanvas(target: EventTarget | null): boolean {
    const canvas = this.app?.canvas;
    if (canvas === undefined) return false;
    return target === canvas;
  }

  private armFollowupPointerSwallow(): void {
    this.clearFollowupPointerSwallow();
    this.followupPhase = "armingClick";
    this.swallowFollowupTimer = window.setTimeout(() => {
      this.followupPhase = "idle";
      this.swallowFollowupTimer = 0;
    }, FOLLOWUP_POINTER_MS);
  }

  private clearFollowupPointerSwallow(): void {
    this.followupPhase = "idle";
    if (this.swallowFollowupTimer === 0) return;
    window.clearTimeout(this.swallowFollowupTimer);
    this.swallowFollowupTimer = 0;
  }

  private beginCalendarGesture(input: {
    readonly event: PointerEvent;
    readonly point: PointerSample;
    readonly paint: BoardPaintInput;
    readonly axis: DragAxis;
  }): void {
    const height = Math.max(1, this.host.clientHeight);
    const width = Math.max(1, this.host.clientWidth);
    const tray = trayBand(this.trayDock, height);
    const calendarTop = this.trayDock === "top" ? tray.height : 0;
    const calendarHeight = Math.max(1, height - tray.height);
    const layout = layoutCalendarHits({
      tracks: input.paint.tracks,
      camera: this.camera,
      width,
      calendarTop,
      calendarHeight,
      nowMs: input.paint.nowMs,
    });
    this.calendarHits = layout;
    const occupant = this.occupantAt(input.point.x, input.point.y);
    if (occupant !== null) {
      this.gesture = {
        kind: "goal",
        pointerId: input.event.pointerId,
        goal: occupant.goal,
        startX: input.point.x,
        startY: input.point.y,
        x: input.point.x,
        y: input.point.y,
        dragging: false,
      };
      this.drag = null;
      return;
    }
    const cycle = cycleHitAt(layout.cycleHits, input.point.x, input.point.y);
    if (cycle !== null) {
      const edge = cycleEdgeAt(cycle, input.point.y);
      if (edge !== null) {
        this.gesture = {
          kind: "resize",
          pointerId: input.event.pointerId,
          cycle: cycle.cycle,
          track: cycle.track,
          edge,
          startX: input.point.x,
          startY: input.point.y,
          dragging: false,
        };
        this.drag = null;
        return;
      }
      const placement = findCyclePlacement(input.paint.tracks, cycle.cycle);
      const span = trackSpanAt({
        layout,
        x: input.point.x,
        y: input.point.y,
      });
      this.gesture = {
        kind: "moveCycle",
        pointerId: input.event.pointerId,
        cycle: cycle.cycle,
        originTrack: cycle.track,
        originStartMs:
          placement === null ? cycle.startMs : placement.interval.startMs,
        grabMs: span === null ? cycle.startMs : span.instantMs,
        startX: input.point.x,
        startY: input.point.y,
        dragging: false,
      };
      this.drag = null;
      return;
    }
    const span = trackSpanAt({
      layout,
      x: input.point.x,
      y: input.point.y,
    });
    if (span !== null && input.event.shiftKey) {
      this.gesture = {
        kind: "create",
        pointerId: input.event.pointerId,
        track: span.track,
        originMs: span.instantMs,
        currentMs: span.instantMs,
        startX: input.point.x,
        startY: input.point.y,
        dragging: false,
      };
      this.drag = null;
      return;
    }
    this.gesture = null;
    this.drag = {
      pointerId: input.event.pointerId,
      startX: input.point.x,
      startY: input.point.y,
      lastX: input.point.x,
      lastY: input.point.y,
      dragging: false,
      axis: input.axis,
    };
  }

  private updateDirectGesture(input: {
    readonly gesture: BoardGesture;
    readonly point: PointerSample;
    readonly paint: BoardPaintInput;
  }): void {
    const traveled = Math.hypot(
      input.point.x - gestureStartX(input.gesture),
      input.point.y - gestureStartY(input.gesture),
    );
    if (!input.gesture.dragging && traveled < DRAG_THRESHOLD_PX) return;
    input.gesture.dragging = true;
    this.didDrag = true;
    this.ignoreSceneTap = true;
    if (input.gesture.kind === "goal") {
      input.gesture.x = input.point.x;
      input.gesture.y = input.point.y;
    }
    if (input.gesture.kind === "create") {
      const layout = this.calendarHits;
      if (layout !== null) {
        const span = trackSpanAt({
          layout,
          x: input.point.x,
          y: input.point.y,
        });
        if (span !== null) input.gesture.currentMs = span.instantMs;
      }
    }
    this.overlay = this.overlayForGesture(
      input.gesture,
      input.paint,
      input.point,
    );
    this.paint(input.paint);
  }

  private finishDirectGesture(
    paint: BoardPaintInput,
    point: PointerSample,
  ): void {
    const gesture = this.gesture;
    if (gesture === null) return;
    if (!gesture.dragging) {
      this.finishDirectClick(gesture, paint, point);
      return;
    }
    if (gesture.kind === "goal") {
      this.dropGoal(gesture.goal, point);
      return;
    }
    if (gesture.kind === "resize" || gesture.kind === "moveCycle") {
      const preview = this.cyclePreview(gesture, paint, point);
      if (preview === null || preview.constrained) return;
      const interval = intervalFromMs(
        preview.interval.startMs,
        preview.interval.endMs,
        paint.timeZone,
      );
      if (interval === null) return;
      this.bus.publish({
        kind: "placeCycle",
        cycle: gesture.cycle,
        track: preview.track,
        interval,
      });
      return;
    }
    if (gesture.kind === "create") {
      const preview = this.createPreview(gesture, paint);
      if (preview === null || preview.constrained) return;
      const interval = intervalFromMs(
        preview.interval.startMs,
        preview.interval.endMs,
        paint.timeZone,
      );
      if (interval === null) return;
      this.bus.publish({
        kind: "createCycle",
        track: gesture.track,
        interval,
      });
    }
  }

  private finishDirectClick(
    gesture: BoardGesture,
    paint: BoardPaintInput,
    point: PointerSample,
  ): void {
    if (gesture.kind === "resize") {
      this.ignoreSceneTap = true;
      this.bus.publish({ kind: "openCycleEndpoints", cycle: gesture.cycle });
      return;
    }
    if (gesture.kind === "moveCycle") {
      const layout = this.calendarHits;
      if (layout === null) return;
      const hit = cycleHitAt(layout.cycleHits, point.x, point.y);
      if (hit !== null && point.y <= hit.labelY + 18) {
        this.ignoreSceneTap = true;
        this.bus.publish({ kind: "openCycleEndpoints", cycle: hit.cycle });
      }
      return;
    }
    if (gesture.kind === "create") {
      this.commitDefaultCycle(gesture.track, gesture.originMs, paint);
      return;
    }
  }

  private tryCreateOnEmptyClick(point: PointerSample): void {
    const layout = this.calendarHits;
    if (layout === null) return;
    if (cycleHitAt(layout.cycleHits, point.x, point.y) !== null) return;
    const span = trackSpanAt({ layout, x: point.x, y: point.y });
    if (span === null) return;
    this.clearPendingCreate();
    this.pendingCreate = { track: span.track, instantMs: span.instantMs };
    this.pendingCreateTimer = window.setTimeout(() => {
      const pending = this.pendingCreate;
      const latest = this.lastPaint;
      this.pendingCreate = null;
      this.pendingCreateTimer = 0;
      if (pending === null || latest === null) return;
      this.commitDefaultCycle(pending.track, pending.instantMs, latest);
      if (this.lastPaint !== null) this.paint(this.lastPaint);
    }, EMPTY_CLICK_CREATE_MS);
  }

  private clearPendingCreate(): void {
    if (this.pendingCreateTimer !== 0) {
      window.clearTimeout(this.pendingCreateTimer);
      this.pendingCreateTimer = 0;
    }
    this.pendingCreate = null;
  }

  private commitDefaultCycle(
    track: string,
    instantMs: number,
    paint: BoardPaintInput,
  ): void {
    const layout = this.calendarHits;
    if (layout === null) return;
    const column = layout.columns.find((row) => row.track === track);
    const row = findTrackRow(layout.tracks, track);
    if (column === undefined || row === null) return;
    const intervalMs = defaultCycleAt({
      instantMs,
      rhythmMs: column.scale.rhythmMs,
      timeZone: paint.timeZone,
      track: row,
    });
    if (intervalMs === null) {
      this.overlay = {
        ...EMPTY_CALENDAR_OVERLAY,
        preview: {
          track,
          startMs: instantMs,
          endMs: instantMs + column.scale.rhythmMs,
          constrained: true,
        },
      };
      return;
    }
    const interval = intervalFromMs(
      intervalMs.startMs,
      intervalMs.endMs,
      paint.timeZone,
    );
    if (interval === null) return;
    this.ignoreSceneTap = true;
    this.bus.publish({ kind: "createCycle", track, interval });
  }

  private dropGoal(goal: string, point: PointerSample): void {
    const height = Math.max(1, this.host.clientHeight);
    const tray = trayBand(this.trayDock, height);
    if (point.y >= tray.top && point.y <= tray.top + tray.height) {
      this.bus.publish({ kind: "unscheduleGoal", goal });
      return;
    }
    const layout = this.calendarHits;
    if (layout === null) return;
    const hit = cycleHitAt(layout.cycleHits, point.x, point.y);
    if (hit === null) return;
    this.bus.publish({ kind: "scheduleGoal", goal, cycle: hit.cycle });
  }

  private overlayForGesture(
    gesture: BoardGesture,
    paint: BoardPaintInput,
    point: PointerSample,
  ): CalendarOverlay {
    if (gesture.kind === "goal") {
      const height = Math.max(1, this.host.clientHeight);
      const tray = trayBand(this.trayDock, height);
      const overTray = point.y >= tray.top && point.y <= tray.top + tray.height;
      const layout = this.calendarHits;
      const hit =
        layout === null ? null : cycleHitAt(layout.cycleHits, point.x, point.y);
      const record = paint.goals.get(gesture.goal);
      const title =
        record === undefined
          ? goalTitleLabel("")
          : goalTitleLabel(record.title);
      let tension = false;
      if (hit !== null) {
        tension = scheduleHasTension(
          scheduleTension({
            goal: gesture.goal,
            cycle: hit.cycle,
            tracks: paint.tracks,
            schedule: paint.schedule,
            dues: paint.dues,
            blocks: paint.blocks,
          }),
        );
      }
      return {
        highlightCycle: hit === null ? null : hit.cycle,
        tension,
        trayDrop: overTray,
        preview: null,
        tooltip: null,
        ghost: { title, x: point.x, y: point.y },
        insertionTitle: hit === null ? null : title,
      };
    }
    if (gesture.kind === "resize" || gesture.kind === "moveCycle") {
      const preview = this.cyclePreview(gesture, paint, point);
      if (preview === null) return EMPTY_CALENDAR_OVERLAY;
      const edgeMs =
        gesture.kind === "resize" && gesture.edge === "start"
          ? preview.interval.startMs
          : preview.interval.endMs;
      const tooltipText =
        gesture.kind === "resize" && gesture.edge === "end"
          ? formatCycleEndEndpoint(preview.interval.endMs, paint.timeZone)
          : formatCycleEndpoint(edgeMs, paint.timeZone);
      return {
        highlightCycle: null,
        tension: preview.constrained,
        trayDrop: false,
        preview: {
          track: preview.track,
          startMs: preview.interval.startMs,
          endMs: preview.interval.endMs,
          constrained: preview.constrained,
        },
        tooltip: { x: point.x, y: point.y, text: tooltipText },
        ghost: null,
        insertionTitle: null,
      };
    }
    if (gesture.kind === "create") {
      const preview = this.createPreview(gesture, paint);
      if (preview === null) return EMPTY_CALENDAR_OVERLAY;
      return {
        highlightCycle: null,
        tension: preview.constrained,
        trayDrop: false,
        preview: {
          track: gesture.track,
          startMs: preview.interval.startMs,
          endMs: preview.interval.endMs,
          constrained: preview.constrained,
        },
        tooltip: {
          x: point.x,
          y: point.y,
          text: `${formatCycleEndpoint(preview.interval.startMs, paint.timeZone)} → ${formatCycleEndEndpoint(preview.interval.endMs, paint.timeZone)}`,
        },
        ghost: null,
        insertionTitle: null,
      };
    }
    return EMPTY_CALENDAR_OVERLAY;
  }

  private cyclePreview(
    gesture: Extract<BoardGesture, { kind: "resize" | "moveCycle" }>,
    paint: BoardPaintInput,
    point: PointerSample,
  ): {
    readonly track: string;
    readonly interval: MsInterval;
    readonly constrained: boolean;
  } | null {
    const layout = this.calendarHits;
    if (layout === null) return null;
    const span = trackSpanAt({ layout, x: point.x, y: point.y });
    const placement = findCyclePlacement(paint.tracks, gesture.cycle);
    if (placement === null) return null;
    if (gesture.kind === "resize") {
      const column = layout.columns.find((row) => row.track === gesture.track);
      const row = findTrackRow(layout.tracks, gesture.track);
      if (column === undefined || row === null) return null;
      const instantMs =
        span !== null && span.track === gesture.track
          ? span.instantMs
          : placement.interval.startMs;
      const resized = resizeCycleInterval({
        interval: placement.interval,
        edge: gesture.edge,
        instantMs,
        rhythmMs: column.scale.rhythmMs,
        timeZone: paint.timeZone,
        track: row,
        cycle: gesture.cycle,
      });
      if (resized === null) {
        return {
          track: gesture.track,
          interval: placement.interval,
          constrained: true,
        };
      }
      return {
        track: gesture.track,
        interval: resized.interval,
        constrained: resized.constrained,
      };
    }
    const targetTrack = span === null ? gesture.originTrack : span.track;
    const column = layout.columns.find((row) => row.track === targetTrack);
    const row = findTrackRow(layout.tracks, targetTrack);
    if (column === undefined || row === null) return null;
    const grabMs = span === null ? gesture.grabMs : span.instantMs;
    const moved = moveCycleInterval({
      interval: placement.interval,
      deltaMs: grabMs - gesture.grabMs,
      rhythmMs: column.scale.rhythmMs,
      timeZone: paint.timeZone,
      track: row,
      cycle: gesture.cycle,
    });
    if (moved === null) {
      return {
        track: targetTrack,
        interval: placement.interval,
        constrained: true,
      };
    }
    return {
      track: targetTrack,
      interval: moved.interval,
      constrained: moved.constrained,
    };
  }

  private createPreview(
    gesture: Extract<BoardGesture, { kind: "create" }>,
    paint: BoardPaintInput,
  ): { readonly interval: MsInterval; readonly constrained: boolean } | null {
    const layout = this.calendarHits;
    if (layout === null) return null;
    const column = layout.columns.find((row) => row.track === gesture.track);
    const row = findTrackRow(layout.tracks, gesture.track);
    if (column === undefined || row === null) return null;
    const interval = rangeFromDrag({
      originMs: gesture.originMs,
      currentMs: gesture.currentMs,
      rhythmMs: column.scale.rhythmMs,
      timeZone: paint.timeZone,
      track: row,
    });
    if (interval === null) {
      return {
        interval: {
          startMs: Math.min(gesture.originMs, gesture.currentMs),
          endMs: Math.max(gesture.originMs, gesture.currentMs),
        },
        constrained: true,
      };
    }
    return { interval, constrained: false };
  }

  private trayGoalAt(x: number, y: number): TrayGoalHit | null {
    for (const hit of this.trayGoalHits) {
      if (
        x >= hit.x &&
        x <= hit.x + hit.width &&
        y >= hit.y &&
        y <= hit.y + hit.height
      ) {
        return hit;
      }
    }
    return null;
  }

  private occupantAt(x: number, y: number): OccupantHit | null {
    for (const hit of this.occupantHits) {
      if (
        x >= hit.x &&
        x <= hit.x + hit.width &&
        y >= hit.y &&
        y <= hit.y + hit.height
      ) {
        return hit;
      }
    }
    return null;
  }

  private canvasPoint(event: PointerEvent): PointerSample {
    const canvas = this.app?.canvas;
    if (canvas === undefined) {
      return { x: event.clientX, y: event.clientY };
    }
    const rect = canvas.getBoundingClientRect();
    return {
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
    };
  }

  private capturePointer(pointerId: number): void {
    const canvas = this.app?.canvas;
    if (canvas === undefined) return;
    try {
      canvas.setPointerCapture(pointerId);
    } catch (error) {
      if (!(error instanceof DOMException)) throw error;
    }
  }

  private releasePointer(pointerId: number): void {
    const canvas = this.app?.canvas;
    if (canvas === undefined) return;
    if (!canvas.hasPointerCapture(pointerId)) return;
    canvas.releasePointerCapture(pointerId);
  }

  private resetFraming(paint: BoardPaintInput): void {
    const tracks = tracksForCalendar(paint.tracks);
    this.mobileUserFocused = false;
    this.camera = resetScaleFraming({
      camera: this.camera,
      trackCount: tracks.length,
    });
    const width = Math.max(1, this.host.clientWidth);
    if (this.canFrameMobile(width, tracks.length)) {
      this.camera = {
        viewedInstantMs: this.camera.viewedInstantMs,
        trackOriginX: this.camera.trackOriginX,
        timeZoom: this.camera.timeZoom,
        scaleZoom: this.camera.scaleZoom,
        scaleFocus: defaultMobileScaleFocus(tracks.length),
      };
      this.camera = this.framedMobileCamera(paint, width);
      this.framedMobile = true;
      this.mobileFrameKey = `${String(width)}:${String(tracks.length)}`;
      return;
    }
    this.framedMobile = false;
    this.mobileFrameKey = "";
  }

  private glideToNow(): void {
    const paint = this.lastPaint;
    if (paint === null) return;
    this.cancelGlide();
    const start = this.camera.viewedInstantMs;
    const target = paint.nowMs;
    if (start === target) return;
    const startedAt = performance.now();
    const step = (now: number): void => {
      const latest = this.lastPaint;
      if (latest === null) {
        this.glideFrame = 0;
        return;
      }
      const t = Math.min(1, (now - startedAt) / GLIDE_MS);
      const eased = 1 - (1 - t) * (1 - t);
      this.camera = {
        viewedInstantMs: start + (latest.nowMs - start) * eased,
        trackOriginX: this.camera.trackOriginX,
        timeZoom: this.camera.timeZoom,
        scaleZoom: this.camera.scaleZoom,
        scaleFocus: this.camera.scaleFocus,
      };
      this.paint(latest);
      if (t < 1) {
        this.glideFrame = requestAnimationFrame(step);
        return;
      }
      this.glideFrame = 0;
    };
    this.glideFrame = requestAnimationFrame(step);
  }

  private cancelGlide(): void {
    if (this.glideFrame === 0) return;
    cancelAnimationFrame(this.glideFrame);
    this.glideFrame = 0;
  }

  private resize(): void {
    const app = this.app;
    if (app === null) return;
    const width = Math.max(1, this.host.clientWidth);
    const height = Math.max(1, this.host.clientHeight);
    app.renderer.resize(width, height);
  }

  private syncTicker(): void {
    const app = this.app;
    if (app === null) return;
    if (this.overlayOpen) {
      app.ticker.stop();
      return;
    }
    app.ticker.start();
  }

  private readonly onVisibility = (): void => {
    this.tickClock();
  };

  private tickClock(): void {
    const paint = this.lastPaint;
    if (paint === null || document.hidden) return;
    this.paint({
      ...paint,
      nowMs: Date.now(),
    });
  }

  destroy(): void {
    this.cancelGlide();
    this.clearPendingCreate();
    this.clearFollowupPointerSwallow();
    if (this.relayoutFrame !== 0) {
      cancelAnimationFrame(this.relayoutFrame);
      this.relayoutFrame = 0;
    }
    this.unsubJump?.();
    this.unsubJump = null;
    this.unsubJumpCycle?.();
    this.unsubJumpCycle = null;
    this.unsubDock?.();
    this.unsubDock = null;
    if (this.clockTimer !== null) {
      clearInterval(this.clockTimer);
      this.clockTimer = null;
    }
    document.removeEventListener("visibilitychange", this.onVisibility);
    this.hostObserver?.disconnect();
    this.hostObserver = null;
    this.columnListener = null;
    window.removeEventListener("resize", this.onResize);
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("pointermove", this.onPointerMove);
    window.removeEventListener("pointerup", this.onPointerUp);
    window.removeEventListener("pointercancel", this.onPointerUp);
    window.removeEventListener("pointerdown", this.onFollowupPointerDown, true);
    window.removeEventListener("click", this.onFollowupClick, true);
    const app = this.app;
    if (app !== null) {
      app.canvas.removeEventListener("wheel", this.onWheel);
      app.canvas.removeEventListener("pointerdown", this.onPointerDown);
      app.canvas.removeEventListener("lostpointercapture", this.onPointerUp);
      app.canvas.removeEventListener("dblclick", this.onDoubleClick);
      app.canvas.remove();
      app.destroy(true);
    }
    this.app = null;
    this.pixi = null;
    this.world = null;
  }
}

function gestureStartX(gesture: BoardGesture): number {
  return gesture.startX;
}

function gestureStartY(gesture: BoardGesture): number {
  return gesture.startY;
}
