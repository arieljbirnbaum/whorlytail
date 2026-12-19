import type { WireTrackRow } from "../domain/tracks.ts";
import type { IntentBus } from "../intent/bus.ts";
import { paintCalendarLayer } from "./board-calendar.ts";
import { paintChronometerLayer } from "./board-chronometer.ts";
import {
  type BoardPaintInput,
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
  centeredTrackIndex,
  clampTrackOriginX,
  jumpCameraToCycle,
  jumpCameraToNow,
  layoutTrackColumns,
  RHYTHM_HEIGHT_PX,
  scalesForTracks,
  scrollDeltaFromPixels,
  TRACK_MIN_WIDTH_PX,
  type TrackColumnLayout,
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
  private camera: CalendarCamera = {
    viewedInstantMs: 0,
    trackOriginX: 0,
  };
  private cameraSeeded = false;
  private columnListener:
    | ((columns: readonly TrackColumnLayout[]) => void)
    | null = null;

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

    if (event.shiftKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)) {
      const deltaX = event.shiftKey ? event.deltaY : event.deltaX;
      this.camera = {
        viewedInstantMs: this.camera.viewedInstantMs,
        trackOriginX: clampTrackOriginX({
          trackOriginX: this.camera.trackOriginX + deltaX,
          trackCount: paint.tracks.length,
          viewportWidth: width,
          padX: PAD_X,
          minColumnWidth: TRACK_MIN_WIDTH_PX,
        }),
      };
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
      this.camera = {
        viewedInstantMs: this.camera.viewedInstantMs,
        trackOriginX: clampTrackOriginX({
          trackOriginX: this.camera.trackOriginX + sign * TRACK_MIN_WIDTH_PX,
          trackCount: paint.tracks.length,
          viewportWidth: width,
          padX: PAD_X,
          minColumnWidth: TRACK_MIN_WIDTH_PX,
        }),
      };
      this.paint(paint);
    }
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
    this.clockTimer = setInterval(() => {
      this.tickClock();
    }, CLOCK_TICK_MS);
    document.addEventListener("visibilitychange", this.onVisibility);
    app.stage.addChild(this.world);
    app.canvas.addEventListener("wheel", this.onWheel, { passive: false });
    app.canvas.addEventListener("keydown", this.onKeyDown);
    this.unsubJump = this.bus.subscribe({
      kind: "jumpToNow",
      listener: () => {
        if (this.lastPaint === null) return;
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
          padX: PAD_X,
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
    if (!this.cameraSeeded) {
      this.camera = {
        viewedInstantMs: input.nowMs,
        trackOriginX: 0,
      };
      this.cameraSeeded = true;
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

    this.camera = paintCalendarLayer({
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

  private trackColumns(): readonly TrackColumnLayout[] {
    const paint = this.lastPaint;
    if (paint === null || paint.tracks.length === 0) return [];
    const width = Math.max(1, this.host.clientWidth);
    const trackOriginX = clampTrackOriginX({
      trackOriginX: this.camera.trackOriginX,
      trackCount: paint.tracks.length,
      viewportWidth: width,
      padX: PAD_X,
      minColumnWidth: TRACK_MIN_WIDTH_PX,
    });
    return layoutTrackColumns({
      scales: scalesForTracks({
        tracks: paint.tracks,
        rhythmHeightPx: RHYTHM_HEIGHT_PX,
      }),
      viewportWidth: width,
      padX: PAD_X,
      minColumnWidth: TRACK_MIN_WIDTH_PX,
      trackOriginX,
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
    const scales = scalesForTracks({
      tracks: input.tracks,
      rhythmHeightPx: RHYTHM_HEIGHT_PX,
    });
    const columns = layoutTrackColumns({
      scales,
      viewportWidth: input.viewportWidth,
      padX: PAD_X,
      minColumnWidth: TRACK_MIN_WIDTH_PX,
      trackOriginX: this.camera.trackOriginX,
    });
    const centerIndex = centeredTrackIndex({
      columns,
      viewportWidth: input.viewportWidth,
    });
    const centered = columns[centerIndex];
    const weekPxPerMs = RHYTHM_HEIGHT_PX / (7 * 24 * 60 * 60 * 1000);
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
    const app = this.app;
    if (app !== null) {
      app.canvas.removeEventListener("wheel", this.onWheel);
      app.canvas.removeEventListener("keydown", this.onKeyDown);
      app.canvas.remove();
      app.destroy(true);
    }
    this.app = null;
    this.pixi = null;
    this.world = null;
  }
}
