import type { WireTrackRow } from "../domain/tracks.ts";
import type { IntentBus } from "../intent/bus.ts";
import {
  type CalendarPaintResult,
  paintCalendarLayer,
} from "./board-calendar.ts";
import { paintChronometerLayer } from "./board-chronometer.ts";
import {
  type BoardPaintInput,
  CALENDAR_PAD_X,
  cssHex,
  type PixiContainer,
  type PixiModule,
  trayBand,
} from "./board-paint-helpers.ts";
import { paintTrayLayer } from "./board-tray.ts";
import {
  applyScrollDelta,
  type CalendarCamera,
  centeredTrackIndex,
  clampScaleFocus,
  clampTrackOriginX,
  defaultCalendarCamera,
  jumpCameraToCycle,
  jumpCameraToNow,
  layoutTrackColumns,
  originToCenterFocus,
  panScaleFocus,
  resetScaleFraming,
  rhythmHeightPx,
  scalesForTracks,
  scrollDeltaFromPixels,
  TRACK_COMPRESSED_MIN_WIDTH_PX,
  TRACK_MIN_WIDTH_PX,
  type TrackColumnLayout,
  trackIndexAtX,
  trackStripWidth,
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
const DRAG_THRESHOLD_PX = 5;
const GLIDE_MS = 280;
const WHEEL_ZOOM_SENSITIVITY = 0.0018;

type PointerSample = {
  readonly x: number;
  readonly y: number;
};

type DragSession = {
  readonly pointerId: number;
  readonly startX: number;
  readonly startY: number;
  lastX: number;
  lastY: number;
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
  private camera: CalendarCamera = defaultCalendarCamera({
    nowMs: 0,
    trackCount: 0,
  });
  private cameraSeeded = false;
  private columnListener:
    | ((columns: readonly TrackColumnLayout[]) => void)
    | null = null;
  private drag: DragSession | null = null;
  private pinch: PinchSession | null = null;
  private readonly pointers = new Map<number, PointerSample>();
  private glideFrame = 0;
  private suppressTap = false;
  private cycleHits: CalendarPaintResult["cycleHits"] = [];
  private cycleTapTimer = 0;

  private readonly onResize = (): void => {
    this.resize();
    if (this.lastPaint !== null) this.paint(this.lastPaint);
  };

  private readonly onWheel = (event: WheelEvent): void => {
    if (this.focusOpen) return;
    event.preventDefault();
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
        paint,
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
        deltaXPx: sign * TRACK_MIN_WIDTH_PX,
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
    const paint = this.lastPaint;
    if (paint === null) return;
    const height = Math.max(1, this.host.clientHeight);
    const tray = trayBand(this.trayDock, height);
    if (event.offsetY >= tray.top && event.offsetY <= tray.top + tray.height) {
      return;
    }
    this.pointers.set(event.pointerId, { x: event.offsetX, y: event.offsetY });
    if (this.pointers.size >= 2) {
      this.beginPinch();
      this.drag = null;
      return;
    }
    this.drag = {
      pointerId: event.pointerId,
      startX: event.offsetX,
      startY: event.offsetY,
      lastX: event.offsetX,
      lastY: event.offsetY,
      dragging: false,
    };
    this.suppressTap = false;
  };

  private readonly onPointerMove = (event: PointerEvent): void => {
    if (this.focusOpen) return;
    const paint = this.lastPaint;
    if (paint === null) return;
    if (!this.pointers.has(event.pointerId)) return;
    this.pointers.set(event.pointerId, { x: event.offsetX, y: event.offsetY });
    const width = Math.max(1, this.host.clientWidth);
    const height = Math.max(1, this.host.clientHeight);
    if (this.pinch !== null) {
      this.updatePinch({
        paint,
        viewportWidth: width,
        viewportHeight: height,
      });
      this.paint(paint);
      return;
    }
    const drag = this.drag;
    if (drag === null || drag.pointerId !== event.pointerId) return;
    const dx = event.offsetX - drag.lastX;
    const dy = event.offsetY - drag.lastY;
    const traveled = Math.hypot(
      event.offsetX - drag.startX,
      event.offsetY - drag.startY,
    );
    if (!drag.dragging && traveled < DRAG_THRESHOLD_PX) return;
    drag.dragging = true;
    this.suppressTap = true;
    if (this.world !== null) this.world.eventMode = "none";
    drag.lastX = event.offsetX;
    drag.lastY = event.offsetY;
    this.panHorizontally({
      deltaXPx: -dx,
      tracks: paint.tracks,
      viewportWidth: width,
    });
    this.scrollByPixels({
      deltaYPx: -dy,
      tracks: paint.tracks,
      viewportWidth: width,
    });
    this.paint(paint);
  };

  private readonly onPointerUp = (event: PointerEvent): void => {
    this.pointers.delete(event.pointerId);
    if (this.pinch !== null) {
      if (
        event.pointerId === this.pinch.pointerA ||
        event.pointerId === this.pinch.pointerB
      ) {
        this.pinch = null;
      }
    }
    if (this.drag !== null && this.drag.pointerId === event.pointerId) {
      this.drag = null;
    }
    if (this.world !== null) this.world.eventMode = "passive";
    if (this.pointers.size < 2) this.pinch = null;
  };

  private readonly onDoubleClick = (event: MouseEvent): void => {
    if (this.focusOpen) return;
    const paint = this.lastPaint;
    if (paint === null) return;
    const height = Math.max(1, this.host.clientHeight);
    const tray = trayBand(this.trayDock, height);
    if (event.offsetY >= tray.top && event.offsetY <= tray.top + tray.height) {
      return;
    }
    this.cancelCycleActivate();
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

  private readonly onClickCapture = (event: MouseEvent): void => {
    if (!this.suppressTap) return;
    event.preventDefault();
    event.stopPropagation();
    this.suppressTap = false;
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
    app.canvas.setAttribute("aria-label", "Plan calendar");
    app.canvas.setAttribute("tabindex", "0");
    app.canvas.style.touchAction = "none";
    app.stage.addChild(this.world);
    app.canvas.addEventListener("wheel", this.onWheel, { passive: false });
    window.addEventListener("keydown", this.onKeyDown);
    app.canvas.addEventListener("pointerdown", this.onPointerDown);
    app.canvas.addEventListener("pointermove", this.onPointerMove);
    app.canvas.addEventListener("pointerup", this.onPointerUp);
    app.canvas.addEventListener("pointercancel", this.onPointerUp);
    app.canvas.addEventListener("dblclick", this.onDoubleClick);
    app.canvas.addEventListener("click", this.onClickCapture, true);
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
        const next = jumpCameraToCycle({
          camera: this.camera,
          tracks: paint.tracks,
          cycle: intent.cycle,
          viewportWidth: Math.max(1, this.host.clientWidth),
          padX: CALENDAR_PAD_X,
          minColumnWidth: TRACK_MIN_WIDTH_PX,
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
    const app = this.app;
    const pixi = this.pixi;
    const world = this.world;
    if (app === null || pixi === null || world === null) {
      this.emitColumns();
      return;
    }
    this.resize();
    world.removeChildren();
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
        marigold,
        quiet,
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
        this.queueCycleActivate(cycle, ended);
      },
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
    });
    this.trayScrollY = trayPaint.trayScrollY;
    this.lastTrayLayout = trayPaint.lastTrayLayout;
    this.emitColumns();
  }

  private emitColumns(): void {
    const listener = this.columnListener;
    if (listener === null) return;
    listener(this.trackColumns());
  }

  private calendarTracks(): readonly WireTrackRow[] {
    const paint = this.lastPaint;
    if (paint === null) return [];
    return tracksForCalendar(paint.tracks);
  }

  private trackColumns(): readonly TrackColumnLayout[] {
    const tracks = this.calendarTracks();
    if (tracks.length === 0) return [];
    const width = Math.max(1, this.host.clientWidth);
    const trackOriginX = clampTrackOriginX({
      trackOriginX: this.camera.trackOriginX,
      trackCount: tracks.length,
      viewportWidth: width,
      padX: CALENDAR_PAD_X,
      minColumnWidth: TRACK_MIN_WIDTH_PX,
      compressedMinWidth: TRACK_COMPRESSED_MIN_WIDTH_PX,
      scaleZoom: this.camera.scaleZoom,
      scaleFocus: this.camera.scaleFocus,
    });
    return layoutTrackColumns({
      scales: scalesForTracks({
        tracks,
        rhythmHeightPx: rhythmHeightPx(this.camera.timeZoom),
      }),
      viewportWidth: width,
      padX: CALENDAR_PAD_X,
      minColumnWidth: TRACK_MIN_WIDTH_PX,
      compressedMinWidth: TRACK_COMPRESSED_MIN_WIDTH_PX,
      trackOriginX,
      scaleZoom: this.camera.scaleZoom,
      scaleFocus: this.camera.scaleFocus,
    });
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
    const tracks = tracksForCalendar(input.tracks);
    const columns = layoutTrackColumns({
      scales: scalesForTracks({
        tracks,
        rhythmHeightPx: rhythmHeightPx(this.camera.timeZoom),
      }),
      viewportWidth: input.viewportWidth,
      padX: CALENDAR_PAD_X,
      minColumnWidth: TRACK_MIN_WIDTH_PX,
      compressedMinWidth: TRACK_COMPRESSED_MIN_WIDTH_PX,
      trackOriginX: this.camera.trackOriginX,
      scaleZoom: this.camera.scaleZoom,
      scaleFocus: this.camera.scaleFocus,
    });
    const centerIndex = centeredTrackIndex({
      columns,
      viewportWidth: input.viewportWidth,
    });
    const centered = columns[centerIndex];
    const weekPxPerMs =
      rhythmHeightPx(this.camera.timeZoom) / (7 * 24 * 60 * 60 * 1000);
    const centeredPxPerMs =
      centered === undefined ? weekPxPerMs : centered.scale.pxPerMs;
    const delta = scrollDeltaFromPixels({
      deltaYPx: input.deltaYPx,
      centeredPxPerMs,
    });
    this.camera = applyScrollDelta({
      camera: this.camera,
      delta,
    });
  }

  private panHorizontally(input: {
    readonly deltaXPx: number;
    readonly tracks: readonly WireTrackRow[];
    readonly viewportWidth: number;
  }): void {
    const tracks = tracksForCalendar(input.tracks);
    const strip = trackStripWidth({
      trackCount: tracks.length,
      viewportWidth: input.viewportWidth,
      padX: CALENDAR_PAD_X,
      minColumnWidth: TRACK_MIN_WIDTH_PX,
      compressedMinWidth: TRACK_COMPRESSED_MIN_WIDTH_PX,
      scaleZoom: this.camera.scaleZoom,
      scaleFocus: this.camera.scaleFocus,
    });
    const inner = Math.max(1, input.viewportWidth - CALENDAR_PAD_X * 2);
    if (strip > inner + 0.5) {
      this.camera = {
        viewedInstantMs: this.camera.viewedInstantMs,
        trackOriginX: clampTrackOriginX({
          trackOriginX: this.camera.trackOriginX + input.deltaXPx,
          trackCount: tracks.length,
          viewportWidth: input.viewportWidth,
          padX: CALENDAR_PAD_X,
          minColumnWidth: TRACK_MIN_WIDTH_PX,
          compressedMinWidth: TRACK_COMPRESSED_MIN_WIDTH_PX,
          scaleZoom: this.camera.scaleZoom,
          scaleFocus: this.camera.scaleFocus,
        }),
        timeZoom: this.camera.timeZoom,
        scaleZoom: this.camera.scaleZoom,
        scaleFocus: this.camera.scaleFocus,
      };
      return;
    }
    const typicalWidth = Math.max(1, inner / Math.max(1, tracks.length));
    this.camera = panScaleFocus({
      camera: this.camera,
      deltaFocus: input.deltaXPx / typicalWidth,
      trackCount: tracks.length,
    });
    this.recenterScaleFocus({
      tracks,
      viewportWidth: input.viewportWidth,
    });
  }

  private zoomTimeFromWheel(input: {
    readonly event: WheelEvent;
    readonly paint: BoardPaintInput;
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
    this.recenterScaleFocus({
      tracks,
      viewportWidth: input.viewportWidth,
    });
  }

  private recenterScaleFocus(input: {
    readonly tracks: readonly WireTrackRow[];
    readonly viewportWidth: number;
  }): void {
    const unshifted = layoutTrackColumns({
      scales: scalesForTracks({
        tracks: input.tracks,
        rhythmHeightPx: rhythmHeightPx(this.camera.timeZoom),
      }),
      viewportWidth: input.viewportWidth,
      padX: CALENDAR_PAD_X,
      minColumnWidth: TRACK_MIN_WIDTH_PX,
      compressedMinWidth: TRACK_COMPRESSED_MIN_WIDTH_PX,
      trackOriginX: 0,
      scaleZoom: this.camera.scaleZoom,
      scaleFocus: this.camera.scaleFocus,
    });
    const origin = originToCenterFocus({
      viewportWidth: input.viewportWidth,
      padX: CALENDAR_PAD_X,
      columns: unshifted,
      scaleFocus: this.camera.scaleFocus,
    });
    this.camera = {
      viewedInstantMs: this.camera.viewedInstantMs,
      trackOriginX: clampTrackOriginX({
        trackOriginX: origin,
        trackCount: input.tracks.length,
        viewportWidth: input.viewportWidth,
        padX: CALENDAR_PAD_X,
        minColumnWidth: TRACK_MIN_WIDTH_PX,
        compressedMinWidth: TRACK_COMPRESSED_MIN_WIDTH_PX,
        scaleZoom: this.camera.scaleZoom,
        scaleFocus: this.camera.scaleFocus,
      }),
      timeZoom: this.camera.timeZoom,
      scaleZoom: this.camera.scaleZoom,
      scaleFocus: this.camera.scaleFocus,
    };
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
    readonly paint: BoardPaintInput;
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

  private queueCycleActivate(cycle: string, ended: boolean): void {
    this.cancelCycleActivate();
    this.cycleTapTimer = window.setTimeout(() => {
      this.cycleTapTimer = 0;
      if (ended) {
        this.bus.publish({ kind: "openCycleReview", cycle });
        return;
      }
      this.bus.publish({ kind: "inspectCycle", cycle });
    }, 220);
  }

  private cancelCycleActivate(): void {
    if (this.cycleTapTimer === 0) return;
    window.clearTimeout(this.cycleTapTimer);
    this.cycleTapTimer = 0;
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

  destroy(): void {
    this.cancelGlide();
    this.cancelCycleActivate();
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
    this.hostObserver?.disconnect();
    this.hostObserver = null;
    this.columnListener = null;
    window.removeEventListener("resize", this.onResize);
    const app = this.app;
    if (app !== null) {
      app.canvas.removeEventListener("wheel", this.onWheel);
      window.removeEventListener("keydown", this.onKeyDown);
      app.canvas.removeEventListener("pointerdown", this.onPointerDown);
      app.canvas.removeEventListener("pointermove", this.onPointerMove);
      app.canvas.removeEventListener("pointerup", this.onPointerUp);
      app.canvas.removeEventListener("pointercancel", this.onPointerUp);
      app.canvas.removeEventListener("dblclick", this.onDoubleClick);
      app.canvas.removeEventListener("click", this.onClickCapture, true);
      app.canvas.remove();
      app.destroy(true);
    }
    this.app = null;
    this.pixi = null;
    this.world = null;
  }
}
