import type { WireCycleRow, WireTrackRow } from "../domain/tracks.ts";
import type { IntentBus } from "../intent/bus.ts";
import {
  type CalendarPaintResult,
  type OccupantHit,
  paintCalendarLayer,
} from "./board-calendar.ts";
import { paintChronometerLayer } from "./board-chronometer.ts";
import {
  type BoardGesture,
  beginCalendarGesture,
  createCycleIntent,
  createPreview,
  cyclePreview,
  defaultCycleCommit,
  dropGoalIntent,
  instantOnTrack,
  overlayForGesture,
  type PointerSample,
  placeCycleIntent,
} from "./board-gestures.ts";
import {
  type CalendarOverlay,
  calendarOverlayIsEmpty,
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
  TRACK_HEADER_PX,
  TRAY_MIN_HEIGHT,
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
  computePlanSignals,
  type PlanSignals,
  type PlanUbTarget,
} from "./plan-signals.ts";
import {
  applyScrollDelta,
  type CalendarCamera,
  calendarMinColumnWidth,
  centeredTrackIndex,
  clampScaleFocus,
  cycleBoundsMs,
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
  TRAY_HANDLE_CONTENT_INSET,
  TRAY_HANDLE_INSET,
  TRAY_HANDLE_THICKNESS,
  TRAY_PAD,
  type TrayGraphLayout,
  trayComponentIdAt,
  trayContentHeight,
} from "./tray-layout.ts";

export type { BoardPaintInput } from "./board-paint-helpers.ts";

type Application = InstanceType<PixiModule["Application"]>;
type Container = PixiContainer;

const PAGE_SCROLL_FRACTION = 0.85;
const CLOCK_TICK_MS = 30_000;
const DRAG_THRESHOLD_PX = 5;
const GLIDE_MS = 280;
const WHEEL_ZOOM_SENSITIVITY = 0.0018;
const FOLLOWUP_POINTER_MS = 400;
const EMPTY_CLICK_CREATE_MS = 280;
const CONSTRAINED_PREVIEW_MS = 1200;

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
  readonly componentId: string | null;
};

type TrayGoalHit = {
  readonly goal: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
};

type PinchSession = {
  readonly pointerA: number;
  readonly pointerB: number;
  lastDistance: number;
};

export type BoardHudState = {
  readonly nowOffscreen: boolean;
  readonly nowDirection: "up" | "down";
  readonly nowMs: number;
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
  private trayUserHeight: number | null = null;
  private trayCollapsed = false;
  private readonly componentScrollX = new Map<string, number>();
  private trayHandleDrag: {
    readonly pointerId: number;
    readonly startY: number;
    readonly startHeight: number;
    readonly startUserHeight: number | null;
    dragged: boolean;
  } | null = null;
  private lastPaint: BoardPaintInput | null = null;
  private lastTrayLayout: TrayGraphLayout | null = null;
  private lastColumns: readonly TrackColumnLayout[] = [];
  private hostObserver: ResizeObserver | null = null;
  private relayoutFrame = 0;
  private gesturePaintFrame = 0;
  private pendingGesturePaint: BoardPaintInput | null = null;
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
  private hudListener: ((hud: BoardHudState) => void) | null = null;
  private drag: DragSession | null = null;
  private trayDrag: TrayDragSession | null = null;
  private gesture: BoardGesture | null = null;
  private pinch: PinchSession | null = null;
  private framedMobile = false;
  private mobileFrameKey = "";
  private mobileUserFocused = false;
  private nowTick: {
    readonly x: number;
    readonly y: number;
    readonly direction: "up" | "down";
  } | null = null;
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
  private occupantHits: readonly OccupantHit[] = [];
  private trayGoalHits: readonly TrayGoalHit[] = [];
  private calendarHits: CalendarHitLayout | null = null;
  private selectedCycle: string | null = null;
  private selectedGoal: string | null = null;
  private selectedPlanId: string | null = null;
  private overlay: CalendarOverlay = EMPTY_CALENDAR_OVERLAY;
  private pendingCreateTimer = 0;
  private pendingCreate: {
    readonly track: string;
    readonly instantMs: number;
  } | null = null;
  private constrainedPreviewTimer = 0;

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
    const tray = this.currentTray(height, this.interactionLayout());
    const localY = event.offsetY;
    const overTray = localY >= tray.top && localY <= tray.top + tray.height;

    if (overTray && !this.trayCollapsed) {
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
    if (this.keyTargetsControl(event.target)) return;
    this.cancelGlide();
    const paint = this.lastPaint;
    if (paint === null) return;
    const width = Math.max(1, this.host.clientWidth);
    const height = Math.max(1, this.host.clientHeight);
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      this.stepCanvasSelection(event.key === "ArrowDown" ? 1 : -1);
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
      this.stepCanvasTrack(event.key === "ArrowRight" ? 1 : -1, paint);
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      this.activateCanvasSelection();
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
    const tray = this.currentTray(height, this.interactionLayout());
    const axis: DragAxis = event.pointerType === "touch" ? "undecided" : "free";
    this.cancelGlide();
    this.clearPendingCreate();
    this.clearConstrainedPreview();
    this.didDrag = false;
    this.ignoreSceneTap = false;
    if (
      tray.height > 0 &&
      point.y >= tray.top &&
      point.y <= tray.top + tray.height
    ) {
      if (this.handleContains(point, tray, width)) {
        this.capturePointer(event.pointerId);
        this.pointers.set(event.pointerId, point);
        this.trayHandleDrag = {
          pointerId: event.pointerId,
          startY: point.y,
          startHeight: tray.height,
          startUserHeight: this.trayUserHeight,
          dragged: false,
        };
        return;
      }
      const trayHit =
        event.pointerType === "touch"
          ? null
          : this.trayGoalAt(point.x, point.y);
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
        componentId: this.trayComponentAt({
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
    if (isMobileCalendarViewport(width)) {
      this.drag = {
        pointerId: event.pointerId,
        startX: point.x,
        startY: point.y,
        lastX: point.x,
        lastY: point.y,
        dragging: false,
        axis,
      };
      this.gesture = null;
      return;
    }
    this.beginCalendarGesture({
      event,
      point,
      paint,
      axis,
    });
  };

  private readonly onCanvasHover = (event: PointerEvent): void => {
    this.updateCanvasCursor(event);
  };

  private readonly onCanvasLeave = (): void => {
    const canvas = this.app?.canvas;
    if (canvas === undefined) return;
    canvas.style.cursor = "";
  };

  private readonly onPointerMove = (event: PointerEvent): void => {
    if (this.focusOpen || this.overlayOpen) return;
    const paint = this.lastPaint;
    if (paint === null) return;
    this.updateCanvasCursor(event);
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
    const handleDrag = this.trayHandleDrag;
    if (handleDrag !== null && handleDrag.pointerId === event.pointerId) {
      const delta =
        this.trayDock === "bottom"
          ? handleDrag.startY - point.y
          : point.y - handleDrag.startY;
      if (!handleDrag.dragged && Math.abs(delta) < DRAG_THRESHOLD_PX) return;
      handleDrag.dragged = true;
      const nextHeight = handleDrag.startHeight + delta;
      if (nextHeight < TRAY_MIN_HEIGHT - 12) {
        this.trayCollapsed = true;
        this.trayUserHeight = handleDrag.startUserHeight;
      } else {
        this.trayCollapsed = false;
        this.trayUserHeight = nextHeight;
      }
      this.paint(paint);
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
      this.flushGesturePaint();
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
          } else if (!this.activateSceneTap(drag.startX, drag.startY)) {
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
    if (
      this.trayHandleDrag !== null &&
      this.trayHandleDrag.pointerId === event.pointerId
    ) {
      const dragged = this.trayHandleDrag.dragged;
      const startUserHeight = this.trayHandleDrag.startUserHeight;
      this.trayHandleDrag = null;
      if (dragged && this.trayCollapsed) {
        this.trayUserHeight = startUserHeight;
      }
      const tap = event.type === "pointerup" && !dragged;
      if (tap && this.trayCollapsed) {
        this.trayCollapsed = false;
        if (this.lastPaint !== null) this.paint(this.lastPaint);
      } else if (tap) {
        this.bus.publish({
          kind: "trayDock",
          dock: this.trayDock === "top" ? "bottom" : "top",
        });
      } else if (this.lastPaint !== null) {
        this.paint(this.lastPaint);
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
    const tray = this.currentTray(height, this.interactionLayout());
    if (event.offsetY >= tray.top && event.offsetY <= tray.top + tray.height) {
      return;
    }
    const layout = this.calendarHits;
    if (
      layout !== null &&
      cycleHitAt(layout.cycleHits, event.offsetX, event.offsetY) !== null
    ) {
      return;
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
      autoStart: false,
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
    app.canvas.addEventListener("pointermove", this.onCanvasHover);
    app.canvas.addEventListener("pointerleave", this.onCanvasLeave);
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
        this.trayCollapsed = false;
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
      this.trayHandleDrag = null;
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
    const tray = this.currentTray(height, layout);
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
    const topInset =
      this.trayDock === "bottom" ? TRAY_HANDLE_CONTENT_INSET : TRAY_PAD;
    const bottomInset =
      this.trayDock === "bottom" ? TRAY_PAD : TRAY_HANDLE_CONTENT_INSET;
    if (rect.y < tray.top + topInset) {
      const delta = tray.top + topInset - rect.y;
      nextScroll =
        this.trayDock === "bottom"
          ? this.trayScrollY - delta
          : this.trayScrollY + delta;
    } else if (rect.y + rect.height > trayBottom - bottomInset) {
      const delta = rect.y + rect.height - (trayBottom - bottomInset);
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

  setHudListener(listener: ((hud: BoardHudState) => void) | null): void {
    this.hudListener = listener;
    this.emitHud();
  }

  dropGoalFromClient(goal: string, clientX: number, clientY: number): void {
    const paint = this.lastPaint;
    const canvas = this.app?.canvas;
    if (paint === null || canvas === undefined) return;
    const rect = canvas.getBoundingClientRect();
    this.dropGoal(
      goal,
      { x: clientX - rect.left, y: clientY - rect.top },
      paint,
    );
  }

  repaint(): void {
    const paint = this.lastPaint;
    if (paint === null) return;
    this.paint(paint);
  }

  paint(input: BoardPaintInput): void {
    this.reconcileCanvasSelection(input);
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
    const ground = cssHex("--wt-canvas");
    const ink = cssHex("--wt-ink");
    const marigold = cssHex("--wt-spark");
    const quiet = cssHex("--wt-plan-slate-solid");
    const surface = cssHex("--wt-surface");
    const urgency = cssHex("--wt-danger");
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
      this.emitHud();
      this.renderScene();
      return;
    }

    const layout = layoutTrayGraph({
      goals: input.goals,
      parents: input.parents,
      blocks: input.blocks,
      schedule: input.schedule,
    });
    this.lastTrayLayout = layout;
    this.clampComponentScrolls(width, layout);
    const signals = computePlanSignals({
      dues: input.dues,
      schedule: input.schedule,
      tracks: input.tracks,
      goals: input.goals,
      blocks: input.blocks,
      reviewableCycles: input.reviewableCycles,
      nowMs: input.nowMs,
    });
    const tray = this.currentTray(height, layout);
    const frame = this.calendarFrame(height);
    const calendarTop = frame.top;
    const calendarHeight = frame.height;
    const trackLayout = layoutCalendarTracks({
      tracks: input.tracks,
      camera: this.camera,
      viewportWidth: width,
      padLeft: calendarPadLeft(width),
      padRight: PAD_X,
      minColumnWidth: this.minColumnWidth(width, input.tracks.length),
      compressedMinWidth: TRACK_COMPRESSED_MIN_WIDTH_PX,
    });
    this.camera = trackLayout.camera;
    this.calendarHits = layoutCalendarHits({
      layout: trackLayout,
      width,
      calendarTop,
      calendarHeight,
      nowMs: input.nowMs,
    });

    const painted = paintCalendarLayer({
      layout: this.calendarHits,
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
      onUbActivate: (target) => {
        this.glideToUb(target);
      },
      onSceneActivate: () => {
        this.armFollowupPointerSwallow();
      },
      didDrag: () => this.didDrag || this.ignoreSceneTap,
      ground,
      signals,
      selectedCycle: this.selectedCycle,
      selectedGoal: this.selectedGoal,
    });
    this.camera = painted.camera;
    this.lastColumns = painted.columns;
    this.nowTick = painted.nowTick;
    this.trackSwitchHits = painted.trackSwitchHits;
    this.occupantHits = painted.occupantHits;
    if (!calendarOverlayIsEmpty(this.overlay)) {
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
    }

    if (tray.height > 0) {
      const trayPaint = paintTrayLayer({
        trayDock: this.trayDock,
        trayScrollY: this.trayScrollY,
        componentScrollX: this.componentScrollX,
        collapsed: this.trayCollapsed,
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
        didDrag: () => this.didDrag || this.ignoreSceneTap,
        layout,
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
    } else {
      this.trayGoalHits = [];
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
    this.publishBoardSignals(input, tray, signals);
    this.emitColumns();
    this.emitHud();
    this.publishCanvasSelection();
    this.renderScene();
  }

  private renderScene(): void {
    const app = this.app;
    if (app === null) return;
    app.render();
  }

  private clampComponentScrolls(
    trayWidth: number,
    layout: TrayGraphLayout,
  ): void {
    const live = new Set(layout.components.map((component) => component.id));
    for (const id of [...this.componentScrollX.keys()]) {
      if (!live.has(id)) this.componentScrollX.delete(id);
    }
    for (const component of layout.components) {
      const current = this.componentScrollX.get(component.id);
      if (current === undefined) continue;
      this.componentScrollX.set(
        component.id,
        clampComponentScrollX({
          scrollX: current,
          component,
          trayWidth,
        }),
      );
    }
  }

  private emitColumns(): void {
    const listener = this.columnListener;
    if (listener === null) return;
    listener(this.lastColumns);
  }

  private emitHud(): void {
    const listener = this.hudListener;
    if (listener === null) return;
    const tick = this.nowTick;
    const paint = this.lastPaint;
    listener({
      nowOffscreen: tick !== null && !this.focusOpen,
      nowDirection: tick === null ? "up" : tick.direction,
      nowMs: paint === null ? 0 : paint.nowMs,
    });
  }

  private trackColumns(): readonly TrackColumnLayout[] {
    if (this.calendarHits !== null) return this.calendarHits.columns;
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
      const tray = this.currentTray(
        Math.max(1, this.host.clientHeight),
        layout,
      );
      const hitId = trayComponentIdAt({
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
      if (hitId === null) return;
      const component = layout.components.find((item) => item.id === hitId);
      if (component === undefined) return;
      const next = clampComponentScrollX({
        scrollX: (this.componentScrollX.get(component.id) ?? 0) + deltaX,
        component,
        trayWidth: input.trayWidth,
      });
      this.componentScrollX.set(component.id, next);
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
    const frame = this.calendarFrame(input.viewportHeight);
    const calendarTop = frame.top;
    const calendarHeight = frame.height;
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
    const occupant = this.occupantHits[0];
    this.host.dataset.occupantX =
      occupant === undefined
        ? ""
        : String(Math.round(occupant.x + occupant.width / 2));
    this.host.dataset.occupantY =
      occupant === undefined
        ? ""
        : String(Math.round(occupant.y + occupant.height / 2));
    this.host.dataset.timeZoom = String(this.camera.timeZoom);
    this.host.dataset.viewedInstant = String(
      Math.round(this.camera.viewedInstantMs),
    );
    this.host.dataset.trayComponentScroll = this.trayComponentScrollDataset();
  }

  private trayComponentScrollDataset(): string {
    const layout = this.lastTrayLayout;
    if (layout === null) return "";
    const parts: string[] = [];
    for (const [index, component] of layout.components.entries()) {
      const scrollX = this.componentScrollX.get(component.id) ?? 0;
      parts.push(`${String(index)}:${String(Math.round(scrollX))}`);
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
  }): string | null {
    const layout =
      this.lastTrayLayout ??
      layoutTrayGraph({
        goals: input.paint.goals,
        parents: input.paint.parents,
        blocks: input.paint.blocks,
        schedule: input.paint.schedule,
      });
    return trayComponentIdAt({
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
    if (drag.axis !== "y" && drag.componentId !== null) {
      const componentId = drag.componentId;
      const component = layout.components.find(
        (item) => item.id === componentId,
      );
      if (component !== undefined) {
        const next = clampComponentScrollX({
          scrollX: (this.componentScrollX.get(componentId) ?? 0) - dx,
          component,
          trayWidth: input.trayWidth,
        });
        this.componentScrollX.set(componentId, next);
      }
    }
    if (drag.axis !== "x") {
      const tray = this.currentTray(
        input.viewportHeight,
        this.interactionLayout(),
      );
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
    const frame = this.calendarFrame(input.viewportHeight);
    const calendarTop = frame.top;
    const calendarHeight = frame.height;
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
    if (!this.eventTargetsFollowupSurface(event.target)) {
      this.clearFollowupPointerSwallow();
      return;
    }
    this.followupPhase = "followupClick";
    event.preventDefault();
    event.stopPropagation();
  };

  private readonly onFollowupClick = (event: MouseEvent): void => {
    if (this.followupPhase === "armingClick") {
      if (this.eventTargetsCycleChromeBackdrop(event.target)) {
        this.clearFollowupPointerSwallow();
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      this.followupPhase = "followupPointer";
      return;
    }
    if (this.followupPhase !== "followupClick") return;
    if (!this.eventTargetsFollowupSurface(event.target)) {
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

  private eventTargetsCycleChromeBackdrop(target: EventTarget | null): boolean {
    if (!(target instanceof Element)) return false;
    return target.closest(".cycle-chrome-backdrop") !== null;
  }

  private eventTargetsFollowupSurface(target: EventTarget | null): boolean {
    return (
      this.eventTargetsCanvas(target) ||
      this.eventTargetsCycleChromeBackdrop(target)
    );
  }

  private keyTargetsControl(target: EventTarget | null): boolean {
    if (!(target instanceof Element)) return false;
    if (target === this.app?.canvas) return false;
    return (
      target.closest(
        "button, a, input, textarea, select, summary, [contenteditable], [role=button], [role=link], [role=menuitem], [role=tab]",
      ) !== null
    );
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
    const layout = this.calendarHits;
    if (layout === null) {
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
      return;
    }
    const next = beginCalendarGesture({
      layout,
      paint: input.paint,
      point: input.point,
      pointerId: input.event.pointerId,
      shiftKey: input.event.shiftKey,
      occupant: this.occupantAt(input.point.x, input.point.y),
    });
    if (next !== null) {
      this.gesture = next;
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
      input.point.x - input.gesture.startX,
      input.point.y - input.gesture.startY,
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
        const instantMs = instantOnTrack({
          layout,
          track: input.gesture.track,
          y: input.point.y,
        });
        if (instantMs !== null) input.gesture.currentMs = instantMs;
      }
    }
    const height = Math.max(1, this.host.clientHeight);
    const tray = this.currentTray(height, this.interactionLayout());
    this.overlay = overlayForGesture({
      gesture: input.gesture,
      paint: input.paint,
      point: input.point,
      layout: this.calendarHits,
      trayTop: tray.top,
      trayHeight: tray.height,
    });
    this.scheduleGesturePaint(input.paint);
  }

  private scheduleGesturePaint(paint: BoardPaintInput): void {
    this.pendingGesturePaint = paint;
    if (this.gesturePaintFrame !== 0) return;
    this.gesturePaintFrame = requestAnimationFrame(() => {
      this.gesturePaintFrame = 0;
      const next = this.pendingGesturePaint;
      this.pendingGesturePaint = null;
      if (next !== null) this.paint(next);
    });
  }

  private flushGesturePaint(): void {
    if (this.gesturePaintFrame !== 0) {
      cancelAnimationFrame(this.gesturePaintFrame);
      this.gesturePaintFrame = 0;
    }
    const next = this.pendingGesturePaint;
    this.pendingGesturePaint = null;
    if (next !== null) this.paint(next);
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
      this.dropGoal(gesture.goal, point, paint);
      return;
    }
    const layout = this.calendarHits;
    if (layout === null) return;
    if (gesture.kind === "resize" || gesture.kind === "moveCycle") {
      const preview = cyclePreview({
        gesture,
        paint,
        point,
        layout,
      });
      if (preview === null) return;
      const intent = placeCycleIntent({
        cycle: gesture.cycle,
        preview,
        timeZone: paint.timeZone,
      });
      if (intent === null) return;
      this.bus.publish(intent);
      return;
    }
    if (gesture.kind === "create") {
      const preview = createPreview({
        gesture,
        paint,
        layout,
      });
      if (preview === null) return;
      const intent = createCycleIntent({
        track: gesture.track,
        preview,
        timeZone: paint.timeZone,
      });
      if (intent === null) return;
      this.bus.publish(intent);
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
    const result = defaultCycleCommit({
      track,
      instantMs,
      paint,
      layout,
    });
    if (result.kind === "skip") return;
    if (result.kind === "constrained") {
      this.overlay = result.overlay;
      this.armConstrainedPreviewClear();
      return;
    }
    this.ignoreSceneTap = true;
    this.bus.publish(result.intent);
  }

  private dropGoal(
    goal: string,
    point: PointerSample,
    paint: BoardPaintInput,
  ): void {
    const width = Math.max(1, this.host.clientWidth);
    const height = Math.max(1, this.host.clientHeight);
    const outside =
      point.x < 0 || point.y < 0 || point.x > width || point.y > height;
    if (outside) {
      const scheduled = paint.schedule.some((row) => row.goal === goal);
      if (!scheduled) return;
      this.bus.publish({ kind: "unscheduleGoal", goal });
      return;
    }
    const tray = this.currentTray(height, this.interactionLayout());
    const intent = dropGoalIntent({
      goal,
      point,
      paint,
      layout: this.calendarHits,
      trayTop: tray.top,
      trayHeight: tray.height,
    });
    if (intent === null) return;
    this.bus.publish(intent);
  }

  private armConstrainedPreviewClear(): void {
    this.clearConstrainedPreviewTimer();
    this.constrainedPreviewTimer = window.setTimeout(() => {
      this.constrainedPreviewTimer = 0;
      this.overlay = EMPTY_CALENDAR_OVERLAY;
      if (this.lastPaint !== null) this.paint(this.lastPaint);
    }, CONSTRAINED_PREVIEW_MS);
  }

  private clearConstrainedPreview(): void {
    this.clearConstrainedPreviewTimer();
    if (this.overlay.preview?.constrained === true) {
      this.overlay = EMPTY_CALENDAR_OVERLAY;
    }
  }

  private clearConstrainedPreviewTimer(): void {
    if (this.constrainedPreviewTimer === 0) return;
    window.clearTimeout(this.constrainedPreviewTimer);
    this.constrainedPreviewTimer = 0;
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

  private activateSceneTap(x: number, y: number): boolean {
    const occupant = this.occupantAt(x, y);
    if (occupant !== null) {
      this.selectedCycle = occupant.cycle;
      this.selectedGoal = occupant.goal;
      this.armFollowupPointerSwallow();
      this.bus.publish({ kind: "selectGoal", goal: occupant.goal });
      this.bus.publish({ kind: "openGoalEdit", goal: occupant.goal });
      return true;
    }
    const layout = this.calendarHits;
    if (layout === null) return false;
    const hit = cycleHitAt(layout.cycleHits, x, y);
    if (hit === null || cycleEdgeAt(hit, y) !== null) return false;
    this.selectedCycle = hit.cycle;
    this.selectedGoal = null;
    this.armFollowupPointerSwallow();
    if (hit.ended) {
      this.bus.publish({ kind: "openCycleReview", cycle: hit.cycle });
    } else {
      this.bus.publish({ kind: "inspectCycle", cycle: hit.cycle });
    }
    return true;
  }

  private canvasSelectionItems(): readonly CanvasSelectionItem[] {
    const paint = this.lastPaint;
    if (paint === null) return [];
    const items: CanvasSelectionItem[] = [];
    for (const track of paint.tracks) {
      const cycles = track.cycles
        .slice()
        .sort((left, right) => cycleStartMs(left) - cycleStartMs(right));
      for (const cycle of cycles) {
        items.push({
          cycle: cycle.cycle,
          goal: null,
          track: track.track,
        });
        for (const placement of paint.schedule) {
          if (placement.cycle !== cycle.cycle) continue;
          items.push({
            cycle: cycle.cycle,
            goal: placement.goal,
            track: track.track,
          });
        }
      }
    }
    return items;
  }

  private currentSelectionIndex(items: readonly CanvasSelectionItem[]): number {
    return items.findIndex(
      (item) =>
        item.cycle === this.selectedCycle && item.goal === this.selectedGoal,
    );
  }

  private applyCanvasSelection(item: CanvasSelectionItem): void {
    this.selectedCycle = item.cycle;
    this.selectedGoal = item.goal;
    this.revealCanvasSelection(item);
  }

  private revealCanvasSelection(item: CanvasSelectionItem): void {
    const paint = this.lastPaint;
    if (paint === null) return;
    this.cancelGlide();
    const width = Math.max(1, this.host.clientWidth);
    const next = jumpCameraToCycle({
      camera: this.camera,
      tracks: paint.tracks,
      cycle: item.cycle,
      viewportWidth: width,
      padLeft: calendarPadLeft(width),
      padRight: PAD_X,
      minColumnWidth: this.minColumnWidth(width, paint.tracks.length),
      compressedMinWidth: TRACK_COMPRESSED_MIN_WIDTH_PX,
    });
    if (next !== null) this.camera = next;
    if (isMobileCalendarViewport(width)) {
      const index = paint.tracks.findIndex(
        (track) => track.track === item.track,
      );
      if (index >= 0) {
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
      }
    }
    if (item.goal !== null) this.ensureGoalVisible(item.goal);
    this.paint(paint);
  }

  private stepCanvasSelection(delta: number): void {
    const items = this.canvasSelectionItems();
    if (items.length === 0) return;
    const current = this.currentSelectionIndex(items);
    const nextIndex =
      current < 0
        ? delta > 0
          ? 0
          : items.length - 1
        : (current + delta + items.length) % items.length;
    const next = items[nextIndex];
    if (next === undefined) return;
    this.applyCanvasSelection(next);
  }

  private stepCanvasTrack(delta: number, paint: BoardPaintInput): void {
    const items = this.canvasSelectionItems();
    if (items.length === 0) return;
    const tracks = paint.tracks.map((track) => track.track);
    if (tracks.length === 0) return;
    const current = this.currentSelectionIndex(items);
    const currentTrack =
      current < 0
        ? (tracks[0] ?? "")
        : (items[current]?.track ?? tracks[0] ?? "");
    const foundIndex = tracks.indexOf(currentTrack);
    const trackIndex = Math.max(foundIndex, 0);
    for (let step = 1; step <= tracks.length; step += 1) {
      const rawIndex = trackIndex + delta * step;
      const wrapped =
        ((rawIndex % tracks.length) + tracks.length) % tracks.length;
      const nextTrack = tracks[wrapped];
      if (nextTrack === undefined) continue;
      const next = items.find((item) => item.track === nextTrack);
      if (next === undefined) continue;
      this.applyCanvasSelection(next);
      return;
    }
  }

  private activateCanvasSelection(): void {
    const paint = this.lastPaint;
    if (paint === null) return;
    if (this.selectedGoal !== null) {
      if (!paint.goals.has(this.selectedGoal)) return;
      this.bus.publish({ kind: "selectGoal", goal: this.selectedGoal });
      this.bus.publish({ kind: "openGoalEdit", goal: this.selectedGoal });
      return;
    }
    if (this.selectedCycle === null) return;
    if (cycleEnded(paint, this.selectedCycle)) {
      this.bus.publish({ kind: "openCycleReview", cycle: this.selectedCycle });
      return;
    }
    this.bus.publish({ kind: "inspectCycle", cycle: this.selectedCycle });
  }

  private reconcileCanvasSelection(paint: BoardPaintInput): void {
    if (this.selectedPlanId !== null && this.selectedPlanId !== paint.planId) {
      this.selectedCycle = null;
      this.selectedGoal = null;
    }
    this.selectedPlanId = paint.planId;
    if (
      this.selectedCycle !== null &&
      !paintHasCycle(paint, this.selectedCycle)
    ) {
      this.selectedCycle = null;
      this.selectedGoal = null;
      return;
    }
    if (this.selectedGoal === null) return;
    if (!paint.goals.has(this.selectedGoal)) {
      this.selectedGoal = null;
      return;
    }
    const placement = paint.schedule.find(
      (row) => row.goal === this.selectedGoal,
    );
    if (placement === undefined || placement.cycle !== this.selectedCycle) {
      this.selectedGoal = null;
    }
  }

  private publishCanvasSelection(): void {
    const canvas = this.app?.canvas;
    if (canvas === undefined) return;
    if (this.selectedCycle === null)
      canvas.removeAttribute("data-selected-cycle");
    else canvas.setAttribute("data-selected-cycle", this.selectedCycle);
    if (this.selectedGoal === null)
      canvas.removeAttribute("data-selected-goal");
    else canvas.setAttribute("data-selected-goal", this.selectedGoal);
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

  private interactionLayout(): TrayGraphLayout | null {
    if (this.lastTrayLayout !== null) return this.lastTrayLayout;
    const paint = this.lastPaint;
    if (paint === null) return null;
    return layoutTrayGraph({
      goals: paint.goals,
      parents: paint.parents,
      blocks: paint.blocks,
      schedule: paint.schedule,
    });
  }

  private currentTray(
    viewportHeight: number,
    layout: TrayGraphLayout | null,
  ): {
    readonly top: number;
    readonly height: number;
  } {
    void viewportHeight;
    void layout;
    return { top: 0, height: 0 };
  }

  private calendarFrame(viewportHeight: number): {
    readonly top: number;
    readonly height: number;
  } {
    const tray = this.currentTray(viewportHeight, this.interactionLayout());
    const header = this.focusOpen ? 0 : TRACK_HEADER_PX;
    const trayTop = this.trayDock === "top" ? tray.height : 0;
    return {
      top: trayTop + header,
      height: Math.max(1, viewportHeight - tray.height - header),
    };
  }

  private updateCanvasCursor(event: PointerEvent): void {
    const canvas = this.app?.canvas;
    if (canvas === undefined) return;
    if (this.focusOpen) {
      canvas.style.cursor = "";
      return;
    }
    if (this.trayHandleDrag !== null || this.gesture?.kind === "resize") {
      canvas.style.cursor = "ns-resize";
      return;
    }
    if (this.pointers.size > 0) return;
    const point = this.canvasPoint(event);
    const height = Math.max(1, this.host.clientHeight);
    const width = Math.max(1, this.host.clientWidth);
    const tray = this.currentTray(height, this.interactionLayout());
    if (this.handleContains(point, tray, width)) {
      canvas.style.cursor = "ns-resize";
      return;
    }
    const layout = this.calendarHits;
    if (layout === null) {
      canvas.style.cursor = "";
      return;
    }
    const hit = cycleHitAt(layout.cycleHits, point.x, point.y);
    canvas.style.cursor =
      hit !== null && cycleEdgeAt(hit, point.y) !== null ? "ns-resize" : "";
  }

  private handleContains(
    point: PointerSample,
    tray: { readonly top: number; readonly height: number },
    width: number,
  ): boolean {
    const handleY =
      this.trayDock === "bottom"
        ? tray.top + TRAY_HANDLE_INSET
        : tray.top + tray.height - TRAY_HANDLE_INSET - TRAY_HANDLE_THICKNESS;
    return (
      point.x >= width / 2 - 40 &&
      point.x <= width / 2 + 40 &&
      point.y >= handleY - 10 &&
      point.y <= handleY + 18
    );
  }

  private publishBoardSignals(
    paint: BoardPaintInput,
    tray: { readonly top: number; readonly height: number },
    signals: PlanSignals,
  ): void {
    const layout = this.lastTrayLayout;
    this.host.dataset.planId = paint.planId;
    this.host.dataset.dueAnchors = String(signals.dues.length);
    this.host.dataset.dueStrain = String(
      signals.dues.filter((row) => row.strain).length,
    );
    this.host.dataset.tensionEdges = String(signals.tensions.length);
    this.host.dataset.ubTrackers = String(signals.unfinished.length);
    this.host.dataset.trayCollapsed = this.trayCollapsed ? "true" : "false";
    this.host.dataset.trayComponents =
      layout === null
        ? ""
        : layout.components.map((component) => component.id).join(",");
    this.host.dataset.componentScroll =
      layout === null
        ? ""
        : layout.components
            .map((component) => {
              const scroll = this.componentScrollX.get(component.id) ?? 0;
              return `${component.id}:${String(scroll)}`;
            })
            .join(",");
    const scene = this.host.closest(".scene-frame");
    if (!(scene instanceof HTMLElement)) return;
    scene.style.setProperty("--wt-tray-height", `${String(tray.height)}px`);
    scene.dataset.trayCollapsed = this.trayCollapsed ? "true" : "false";
    scene.dataset.trayDock = tray.height > 0 ? this.trayDock : "right";
  }

  private glideToUb(target: PlanUbTarget): void {
    const paint = this.lastPaint;
    if (paint === null) return;
    if (target.kind === "goal" && target.track === null) {
      if (this.trayCollapsed) {
        this.trayCollapsed = false;
        this.paint(paint);
      }
      this.ensureGoalVisible(target.goal);
    }
    if (target.kind === "cycle") {
      const next = jumpCameraToCycle({
        camera: this.camera,
        tracks: paint.tracks,
        cycle: target.cycle,
        viewportWidth: Math.max(1, this.host.clientWidth),
        padLeft: calendarPadLeft(Math.max(1, this.host.clientWidth)),
        padRight: PAD_X,
        minColumnWidth: this.minColumnWidth(
          Math.max(1, this.host.clientWidth),
          paint.tracks.length,
        ),
        compressedMinWidth: TRACK_COMPRESSED_MIN_WIDTH_PX,
      });
      if (next !== null) {
        this.glideCamera(next);
        return;
      }
    }
    this.glideToInstant(target.instantMs);
  }

  private glideToInstant(instantMs: number): void {
    this.glideCamera({
      viewedInstantMs: instantMs,
      trackOriginX: this.camera.trackOriginX,
      timeZoom: this.camera.timeZoom,
      scaleZoom: this.camera.scaleZoom,
      scaleFocus: this.camera.scaleFocus,
    });
  }

  private glideCamera(target: CalendarCamera): void {
    const paint = this.lastPaint;
    if (paint === null) return;
    this.cancelGlide();
    const startInstant = this.camera.viewedInstantMs;
    const startOrigin = this.camera.trackOriginX;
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
        viewedInstantMs:
          startInstant + (target.viewedInstantMs - startInstant) * eased,
        trackOriginX: startOrigin + (target.trackOriginX - startOrigin) * eased,
        timeZoom: target.timeZoom,
        scaleZoom: target.scaleZoom,
        scaleFocus: target.scaleFocus,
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
    this.glideToInstant(paint.nowMs);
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
    app.ticker.stop();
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
    this.clearConstrainedPreviewTimer();
    this.clearFollowupPointerSwallow();
    if (this.relayoutFrame !== 0) {
      cancelAnimationFrame(this.relayoutFrame);
      this.relayoutFrame = 0;
    }
    if (this.gesturePaintFrame !== 0) {
      cancelAnimationFrame(this.gesturePaintFrame);
      this.gesturePaintFrame = 0;
    }
    this.pendingGesturePaint = null;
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
    this.hudListener = null;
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
      app.canvas.removeEventListener("pointermove", this.onCanvasHover);
      app.canvas.removeEventListener("pointerleave", this.onCanvasLeave);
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

type CanvasSelectionItem = {
  readonly cycle: string;
  readonly goal: string | null;
  readonly track: string;
};

function cycleStartMs(cycle: WireCycleRow): number {
  const bounds = cycleBoundsMs(cycle);
  return bounds === null ? 0 : bounds.startMs;
}

function paintHasCycle(paint: BoardPaintInput, cycle: string): boolean {
  for (const track of paint.tracks) {
    if (track.cycles.some((row) => row.cycle === cycle)) return true;
  }
  return false;
}

function cycleEnded(paint: BoardPaintInput, cycle: string): boolean {
  for (const track of paint.tracks) {
    for (const row of track.cycles) {
      if (row.cycle !== cycle) continue;
      const bounds = cycleBoundsMs(row);
      return bounds !== null && bounds.endMs <= paint.nowMs;
    }
  }
  return false;
}
