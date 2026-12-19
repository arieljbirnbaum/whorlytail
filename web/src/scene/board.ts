import type { WireTrackRow } from "../domain/tracks.ts";
import type { IntentBus } from "../intent/bus.ts";
import {
  type CalendarPaintResult,
  paintCalendarLayer,
} from "./board-calendar.ts";
import { paintChronometerLayer } from "./board-chronometer.ts";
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
  applyScrollDelta,
  type CalendarCamera,
  calendarMinColumnWidth,
  centeredTrackIndex,
  clampScaleFocus,
  defaultCalendarCamera,
  isMobileCalendarViewport,
  jumpCameraToCycle,
  jumpCameraToNow,
  layoutCalendarTracks,
  layoutTrackColumns,
  originToCenterFocusInInner,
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
  readonly componentIndex: number;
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
  private trayDock: "top" | "bottom" = "bottom";
  private trayScrollY = 0;
  private readonly componentScrollX = new Map<number, number>();
  private lastPaint: BoardPaintInput | null = null;
  private lastTrayLayout: TrayGraphLayout | null = null;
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
  private pinch: PinchSession | null = null;
  private framedMobile = false;
  private readonly pointers = new Map<number, PointerSample>();
  private glideFrame = 0;
  private didDrag = false;
  private followupPhase:
    | "idle"
    | "armingClick"
    | "followupPointer"
    | "followupClick" = "idle";
  private swallowFollowupTimer = 0;
  private cycleHits: CalendarPaintResult["cycleHits"] = [];

  private readonly onResize = (): void => {
    this.resize();
    const paint = this.lastPaint;
    if (paint === null) return;
    const width = Math.max(1, this.host.clientWidth);
    const mobile = isMobileCalendarViewport(width);
    if (this.canFrameMobile(width, paint.tracks.length) && !this.framedMobile) {
      this.camera = this.framedMobileCamera(paint, width);
      this.framedMobile = true;
    }
    if (!mobile) this.framedMobile = false;
    this.paint(paint);
  };

  private readonly onWheel = (event: WheelEvent): void => {
    if (this.focusOpen) return;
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
    if (this.focusOpen) return;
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
    if (this.focusOpen) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    const paint = this.lastPaint;
    if (paint === null) return;
    const point = this.canvasPoint(event);
    const height = Math.max(1, this.host.clientHeight);
    const width = Math.max(1, this.host.clientWidth);
    const tray = trayBand(this.trayDock, height);
    const axis: DragAxis = event.pointerType === "touch" ? "undecided" : "free";
    if (point.y >= tray.top && point.y <= tray.top + tray.height) {
      this.didDrag = false;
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
    this.cancelGlide();
    this.didDrag = false;
    this.capturePointer(event.pointerId);
    this.pointers.set(event.pointerId, point);
    if (this.pointers.size >= 2) {
      this.beginPinch();
      this.drag = null;
      this.didDrag = true;
      return;
    }
    this.drag = {
      pointerId: event.pointerId,
      startX: point.x,
      startY: point.y,
      lastX: point.x,
      lastY: point.y,
      dragging: false,
      axis,
    };
  };

  private readonly onPointerMove = (event: PointerEvent): void => {
    if (this.focusOpen) return;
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
    if (this.drag !== null && this.drag.pointerId === event.pointerId) {
      const drag = this.drag;
      this.drag = null;
      const paint = this.lastPaint;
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
        this.paint(paint);
      }
    }
    if (this.pointers.size < 2) this.pinch = null;
  };

  private readonly onDoubleClick = (event: MouseEvent): void => {
    if (this.focusOpen) return;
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
    const seedWidth = Math.max(1, this.host.clientWidth);
    if (!this.cameraSeeded) {
      this.camera = defaultCalendarCamera({
        nowMs: input.nowMs,
        trackCount: calendarTracks.length,
      });
      this.cameraSeeded = true;
      if (this.canFrameMobile(seedWidth, calendarTracks.length)) {
        this.camera = this.framedMobileCamera(input, seedWidth);
        this.framedMobile = true;
      }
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
      if (
        this.canFrameMobile(seedWidth, calendarTracks.length) &&
        !this.framedMobile
      ) {
        this.camera = this.framedMobileCamera(input, seedWidth);
        this.framedMobile = true;
      }
    }
    const app = this.app;
    const pixi = this.pixi;
    const world = this.world;
    if (app === null || pixi === null || world === null) {
      this.emitColumns();
      return;
    }
    this.resize();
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
      didDrag: () => this.didDrag,
      ground,
    });
    this.camera = painted.camera;
    this.cycleHits = painted.cycleHits;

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
    this.publishMobileFrame({
      width,
      tracks: calendarTracks.length,
    });
    this.emitColumns();
  }

  private emitColumns(): void {
    const listener = this.columnListener;
    if (listener === null) return;
    listener(this.trackColumns());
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
      const rects = stackComponents({
        components: layout.components,
        dock: this.trayDock,
        trayTop: tray.top,
        trayHeight: tray.height,
        scrollY: this.trayScrollY,
        scrollXByComponent: this.componentScrollX,
        trayWidth: input.trayWidth,
      });
      const hit = rects.find(
        (rect) =>
          localY >= rect.y &&
          localY <= rect.y + rect.height &&
          input.event.offsetX >= rect.x &&
          input.event.offsetX <= rect.x + rect.width,
      );
      let componentIndex = 0;
      if (hit !== undefined) {
        const found = layout.components.findIndex((component) =>
          component.goals.includes(hit.goal),
        );
        if (found >= 0) componentIndex = found;
      }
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
    return this.centerMobileFocus({
      camera: recenterScaleFocus({
        camera: this.camera,
        tracks: paint.tracks,
        viewportWidth,
        padLeft: calendarPadLeft(viewportWidth),
        padRight: PAD_X,
        minColumnWidth: this.minColumnWidth(viewportWidth, paint.tracks.length),
        compressedMinWidth: TRACK_COMPRESSED_MIN_WIDTH_PX,
      }),
      tracks: paint.tracks,
      viewportWidth,
    });
  }

  private snapMobileTrack(paint: BoardPaintInput): void {
    const width = Math.max(1, this.host.clientWidth);
    this.camera = this.centerMobileFocus({
      camera: snapCameraToNearestTrack({
        camera: this.camera,
        tracks: paint.tracks,
        viewportWidth: width,
        padLeft: calendarPadLeft(width),
        padRight: PAD_X,
        minColumnWidth: this.minColumnWidth(width, paint.tracks.length),
        compressedMinWidth: TRACK_COMPRESSED_MIN_WIDTH_PX,
      }),
      tracks: paint.tracks,
      viewportWidth: width,
    });
  }

  private centerMobileFocus(input: {
    readonly camera: CalendarCamera;
    readonly tracks: BoardPaintInput["tracks"];
    readonly viewportWidth: number;
  }): CalendarCamera {
    const padLeft = calendarPadLeft(input.viewportWidth);
    const minColumnWidth = this.minColumnWidth(
      input.viewportWidth,
      input.tracks.length,
    );
    const layout = layoutCalendarTracks({
      tracks: input.tracks,
      camera: input.camera,
      viewportWidth: input.viewportWidth,
      padLeft,
      padRight: PAD_X,
      minColumnWidth,
      compressedMinWidth: TRACK_COMPRESSED_MIN_WIDTH_PX,
    });
    const unshifted = layoutTrackColumns({
      scales: layout.scales,
      viewportWidth: input.viewportWidth,
      padLeft,
      padRight: PAD_X,
      minColumnWidth,
      compressedMinWidth: TRACK_COMPRESSED_MIN_WIDTH_PX,
      trackOriginX: 0,
      scaleZoom: layout.camera.scaleZoom,
      scaleFocus: layout.camera.scaleFocus,
    });
    const origin = originToCenterFocusInInner({
      viewportWidth: input.viewportWidth,
      padLeft,
      padRight: PAD_X,
      columns: unshifted,
      scaleFocus: layout.camera.scaleFocus,
    });
    return {
      viewedInstantMs: layout.camera.viewedInstantMs,
      trackOriginX: origin,
      timeZoom: layout.camera.timeZoom,
      scaleZoom: layout.camera.scaleZoom,
      scaleFocus: layout.camera.scaleFocus,
    };
  }

  private publishMobileFrame(input: {
    readonly width: number;
    readonly tracks: number;
  }): void {
    const mobile = isMobileCalendarViewport(input.width);
    this.host.dataset.mobileLayout = mobile ? "true" : "false";
    this.host.dataset.trackCount = String(input.tracks);
    const columns = this.trackColumns();
    const focus = centeredTrackIndex({
      columns,
      viewportWidth: input.width,
    });
    const focused = columns[focus];
    this.host.dataset.scaleFocus = String(focus);
    this.host.dataset.focusedTrackWidth =
      focused === undefined ? "0" : String(Math.round(focused.width));
  }

  private trayComponentAt(input: {
    readonly paint: BoardPaintInput;
    readonly x: number;
    readonly y: number;
    readonly trayWidth: number;
    readonly trayTop: number;
    readonly trayHeight: number;
  }): number {
    const layout =
      this.lastTrayLayout ??
      layoutTrayGraph({
        goals: input.paint.goals,
        parents: input.paint.parents,
        blocks: input.paint.blocks,
        schedule: input.paint.schedule,
      });
    const rects = stackComponents({
      components: layout.components,
      dock: this.trayDock,
      trayTop: input.trayTop,
      trayHeight: input.trayHeight,
      scrollY: this.trayScrollY,
      scrollXByComponent: this.componentScrollX,
      trayWidth: input.trayWidth,
    });
    const hit = rects.find(
      (rect) =>
        input.y >= rect.y &&
        input.y <= rect.y + rect.height &&
        input.x >= rect.x &&
        input.x <= rect.x + rect.width,
    );
    if (hit === undefined) return 0;
    const found = layout.components.findIndex((component) =>
      component.goals.includes(hit.goal),
    );
    return Math.max(found, 0);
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
    if (drag.axis !== "y") {
      const component = layout.components[drag.componentIndex];
      if (component !== undefined) {
        const next = clampComponentScrollX({
          scrollX: (this.componentScrollX.get(drag.componentIndex) ?? 0) - dx,
          component,
          trayWidth: input.trayWidth,
        });
        this.componentScrollX.set(drag.componentIndex, next);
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
    const columns = this.trackColumns();
    const centerIndex = centeredTrackIndex({
      columns,
      viewportWidth: input.viewportWidth,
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
    this.clearFollowupPointerSwallow();
    event.preventDefault();
    event.stopPropagation();
  };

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
    canvas.setPointerCapture(pointerId);
  }

  private releasePointer(pointerId: number): void {
    const canvas = this.app?.canvas;
    if (canvas === undefined) return;
    if (!canvas.hasPointerCapture(pointerId)) return;
    canvas.releasePointerCapture(pointerId);
  }

  private resetFraming(paint: BoardPaintInput): void {
    const tracks = tracksForCalendar(paint.tracks);
    this.camera = resetScaleFraming({
      camera: this.camera,
      trackCount: tracks.length,
    });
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
