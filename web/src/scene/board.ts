import type { DependencyEdge } from "../domain/dependencies.ts";
import type { GoalRecord } from "../domain/goals.ts";
import type { ParentLink } from "../domain/parents.ts";
import type { DueRow, SchedulePlacement } from "../domain/schedule.ts";
import type { WireTrackRow } from "../domain/tracks.ts";
import type { IntentBus } from "../intent/bus.ts";
import {
  applyScrollDelta,
  type CalendarCamera,
  centeredTrackIndex,
  clampTrackOriginX,
  cycleBoundsMs,
  instantToY,
  jumpCameraToNow,
  layoutTrackColumns,
  RHYTHM_HEIGHT_PX,
  rhythmLabels,
  scalesForTracks,
  scrollDeltaFromPixels,
  TRACK_MIN_WIDTH_PX,
} from "./projection.ts";

type PixiModule = typeof import("pixi.js");
type Application = InstanceType<PixiModule["Application"]>;
type Container = InstanceType<PixiModule["Container"]>;

export type BoardPaintInput = {
  readonly goals: ReadonlyMap<string, GoalRecord>;
  readonly blocks: readonly DependencyEdge[];
  readonly parents: readonly ParentLink[];
  readonly tracks: readonly WireTrackRow[];
  readonly schedule: readonly SchedulePlacement[];
  readonly dues: readonly DueRow[];
  readonly timeZone: string;
  readonly nowMs: number;
};

const PAD_X = 12;
const PAD_Y = 10;
const COLUMN_GAP = 6;
const KEY_SCROLL_PX = 48;
const PAGE_SCROLL_FRACTION = 0.85;

/**
 * Pixi calendar / chronometer leaf.
 * Scene graph stays imperative; Vue only owns the host element and inputs.
 */
export class PlanBoard {
  private pixi: PixiModule | null = null;
  private app: Application | null = null;
  private world: Container | null = null;
  private focusOpen = false;
  private lastPaint: BoardPaintInput | null = null;
  private hostObserver: ResizeObserver | null = null;
  private relayoutFrame = 0;
  private unsubJump: (() => void) | null = null;
  private camera: CalendarCamera = {
    viewedInstantMs: 0,
    trackOriginX: 0,
  };
  private cameraSeeded = false;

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
    app.canvas.setAttribute("aria-label", "Plan calendar");
    app.canvas.setAttribute("tabindex", "0");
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

  scheduleRelayout(): void {
    if (this.relayoutFrame !== 0) cancelAnimationFrame(this.relayoutFrame);
    this.relayoutFrame = requestAnimationFrame(() => {
      this.relayoutFrame = requestAnimationFrame(() => {
        this.relayoutFrame = 0;
        this.onResize();
      });
    });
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
    if (app === null || pixi === null || world === null) return;
    this.resize();
    world.removeChildren();
    const width = Math.max(1, this.host.clientWidth);
    const height = Math.max(1, this.host.clientHeight);
    const ground = cssHex("--wt-ground");
    const ink = cssHex("--wt-ink");
    const marigold = cssHex("--wt-marigold");
    const quiet = cssHex("--wt-quiet");
    const surface = cssHex("--wt-surface");

    const field = new pixi.Graphics()
      .rect(0, 0, width, height)
      .fill({ color: ground });
    world.addChild(field);

    if (this.focusOpen) {
      this.paintChronometerStub(
        pixi,
        world,
        input,
        width,
        height,
        marigold,
        quiet,
      );
      return;
    }
    this.paintCalendar(
      pixi,
      world,
      input,
      width,
      height,
      ink,
      marigold,
      quiet,
      surface,
    );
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

  private paintChronometerStub(
    pixi: PixiModule,
    world: Container,
    input: BoardPaintInput,
    width: number,
    height: number,
    marigold: number,
    quiet: number,
  ): void {
    const label = new pixi.Text({
      text: input.tracks.length === 0 ? "—" : "now",
      style: {
        fontFamily: "Nunito, sans-serif",
        fontSize: 11,
        fill: quiet,
      },
    });
    label.x = 6;
    label.y = 8;
    world.addChild(label);
    const mark = new pixi.Graphics()
      .rect(4, height / 2 - 1, Math.max(4, width - 8), 2)
      .fill({ color: marigold });
    world.addChild(mark);
  }

  private paintCalendar(
    pixi: PixiModule,
    world: Container,
    input: BoardPaintInput,
    width: number,
    height: number,
    ink: number,
    marigold: number,
    quiet: number,
    surface: number,
  ): void {
    const tracks = input.tracks;
    if (tracks.length === 0) {
      const label = new pixi.Text({
        text: "Calendar scene",
        style: {
          fontFamily: "Nunito, sans-serif",
          fontSize: 16,
          fill: quiet,
        },
      });
      label.x = 16;
      label.y = height / 2 - 10;
      world.addChild(label);
      return;
    }

    this.camera = {
      viewedInstantMs: this.camera.viewedInstantMs,
      trackOriginX: clampTrackOriginX({
        trackOriginX: this.camera.trackOriginX,
        trackCount: tracks.length,
        viewportWidth: width,
        padX: PAD_X,
        minColumnWidth: TRACK_MIN_WIDTH_PX,
      }),
    };

    const scales = scalesForTracks({
      tracks,
      rhythmHeightPx: RHYTHM_HEIGHT_PX,
    });
    const columns = layoutTrackColumns({
      scales,
      viewportWidth: width,
      padX: PAD_X,
      minColumnWidth: TRACK_MIN_WIDTH_PX,
      trackOriginX: this.camera.trackOriginX,
    });
    const alignY = height / 2;
    const viewedInstantMs = this.camera.viewedInstantMs;

    for (const [index, track] of tracks.entries()) {
      const column = columns[index];
      if (column === undefined || !column.visible) continue;
      const colInner = Math.max(24, column.width - COLUMN_GAP);
      const well = new pixi.Graphics()
        .roundRect(column.x, PAD_Y, colInner, height - PAD_Y * 2, 6)
        .fill({ color: surface, alpha: 0.92 });
      world.addChild(well);

      const labels = rhythmLabels({
        rhythmMs: column.scale.rhythmMs,
        viewedInstantMs,
        alignY,
        pxPerMs: column.scale.pxPerMs,
        viewportTop: PAD_Y,
        viewportBottom: height - PAD_Y,
      });
      for (const tick of labels) {
        const y = instantToY({
          instantMs: tick.instantMs,
          viewedInstantMs,
          alignY,
          pxPerMs: column.scale.pxPerMs,
        });
        if (y < PAD_Y || y > height - PAD_Y) continue;
        const rule = new pixi.Graphics()
          .rect(column.x + 4, y, colInner - 8, 1)
          .fill({ color: quiet, alpha: 0.18 });
        world.addChild(rule);
        const tickLabel = new pixi.Text({
          text: tick.text,
          style: {
            fontFamily: "Nunito, sans-serif",
            fontSize: 10,
            fill: quiet,
          },
        });
        tickLabel.x = column.x + 8;
        tickLabel.y = y + 2;
        world.addChild(tickLabel);
      }

      for (const cycle of track.cycles) {
        const bounds = cycleBoundsMs(cycle);
        if (bounds === null) continue;
        const y0 = instantToY({
          instantMs: bounds.startMs,
          viewedInstantMs,
          alignY,
          pxPerMs: column.scale.pxPerMs,
        });
        const y1 = instantToY({
          instantMs: bounds.endMs,
          viewedInstantMs,
          alignY,
          pxPerMs: column.scale.pxPerMs,
        });
        const top = Math.min(y0, y1);
        const h = Math.max(14, Math.abs(y1 - y0));
        if (top + h < PAD_Y || top > height - PAD_Y) continue;
        const ended = bounds.endMs <= input.nowMs;
        const cell = new pixi.Graphics()
          .roundRect(column.x + 10, top, colInner - 20, h, 4)
          .fill({ color: surface, alpha: ended ? 0.55 : 0.95 })
          .stroke({
            width: 1.5,
            color: ended ? marigold : ink,
            alpha: ended ? 0.85 : 0.28,
          });
        cell.eventMode = "static";
        cell.cursor = "pointer";
        const cycleId = cycle.cycle;
        if (ended) {
          cell.on("pointertap", () => {
            this.bus.publish({ kind: "openCycleReview", cycle: cycleId });
          });
        }
        world.addChild(cell);
        const cellLabel = new pixi.Text({
          text: shortId(cycle.cycle),
          style: {
            fontFamily: "Nunito, sans-serif",
            fontSize: 11,
            fill: quiet,
          },
        });
        cellLabel.x = column.x + 16;
        cellLabel.y = top + 4;
        world.addChild(cellLabel);
      }

      const nowY = instantToY({
        instantMs: input.nowMs,
        viewedInstantMs,
        alignY,
        pxPerMs: column.scale.pxPerMs,
      });
      if (nowY >= PAD_Y && nowY <= height - PAD_Y) {
        const nowMark = new pixi.Graphics()
          .rect(column.x + 4, nowY - 1, colInner - 8, 2)
          .fill({ color: marigold, alpha: 0.95 });
        world.addChild(nowMark);
      }
    }

    const align = new pixi.Graphics()
      .rect(PAD_X, alignY - 1, Math.max(4, width - PAD_X * 2), 2)
      .fill({ color: quiet, alpha: 0.45 });
    world.addChild(align);
    const alignHint = new pixi.Text({
      text: "viewed",
      style: {
        fontFamily: "Nunito, sans-serif",
        fontSize: 10,
        fill: quiet,
      },
    });
    alignHint.x = PAD_X + 4;
    alignHint.y = alignY - 14;
    world.addChild(alignHint);
  }

  private resize(): void {
    const app = this.app;
    if (app === null) return;
    const width = Math.max(1, this.host.clientWidth);
    const height = Math.max(1, this.host.clientHeight);
    app.renderer.resize(width, height);
  }

  destroy(): void {
    if (this.relayoutFrame !== 0) {
      cancelAnimationFrame(this.relayoutFrame);
      this.relayoutFrame = 0;
    }
    this.unsubJump?.();
    this.unsubJump = null;
    this.hostObserver?.disconnect();
    this.hostObserver = null;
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

function cssHex(name: string): number {
  const raw = getComputedStyle(document.documentElement)
    .getPropertyValue(name)
    .trim();
  const match = /^#([\da-fA-F]{6})$/.exec(raw);
  const digits = match?.[1];
  if (digits === undefined) {
    throw new Error(`${name} is not a 6-digit hex color`);
  }
  return Number.parseInt(digits, 16);
}

function shortId(id: string): string {
  const slash = id.lastIndexOf("/");
  const tail = slash >= 0 ? id.slice(slash + 1) : id;
  return tail.slice(0, 8);
}
