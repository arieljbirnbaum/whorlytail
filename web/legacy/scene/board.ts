import { resolveInstantMs } from "../domain/datetime.ts";
import type { DependencyEdge } from "../domain/dependencies.ts";
import { findCurrentCycles } from "../domain/do.ts";
import type { GoalRecord } from "../domain/goals.ts";
import type { ParentLink } from "../domain/parents.ts";
import type { DueRow, SchedulePlacement } from "../domain/schedule.ts";
import type { CycleInterval, WireTrackRow } from "../domain/tracks.ts";
import type { IntentBus } from "../intent/bus.ts";

type PixiModule = typeof import("pixi.js");
type Application = InstanceType<PixiModule["Application"]>;
type Container = InstanceType<PixiModule["Container"]>;
type TextStyle = InstanceType<PixiModule["TextStyle"]>;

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

/** Pixi colors taken from the CSS palette (`web/src/tokens.css`). */
type BoardColors = {
  readonly ink: number;
  readonly rust: number;
  readonly cream: number;
  readonly red: number;
  readonly well: number;
  readonly ended: number;
};

function boardColors(): BoardColors {
  return {
    ink: cssHex("--wt-ink"),
    rust: cssHex("--wt-rust"),
    cream: cssHex("--wt-cream"),
    red: cssHex("--wt-red"),
    well: cssHex("--wt-warm-white"),
    ended: cssHex("--wt-marigold"),
  };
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

/**
 * Pixi plan board: calendar ground + backlog tray on one camera.
 * Focus open → chronometer strip layout and tray occluded.
 */
export class PlanBoard {
  private pixi: PixiModule | null = null;
  private app: Application | null = null;
  private world: Container | null = null;
  private calendarLayer: Container | null = null;
  private trayLayer: Container | null = null;
  private readonly host: HTMLElement;
  private readonly bus: IntentBus;
  private focusOpen = true;
  private trayDock: "top" | "bottom" = "bottom";
  private lastPaint: BoardPaintInput | null = null;
  private cameraY = 0;
  private hostObserver: ResizeObserver | null = null;
  private relayoutFrame = 0;
  private readonly onResize = () => {
    this.resize();
    if (this.lastPaint !== null) this.paint(this.lastPaint);
  };

  constructor(host: HTMLElement, bus: IntentBus) {
    this.host = host;
    this.bus = bus;
  }

  async mount(): Promise<void> {
    if (this.app !== null) return;
    const pixi = await import("pixi.js");
    this.pixi = pixi;
    this.world = new pixi.Container();
    this.calendarLayer = new pixi.Container();
    this.trayLayer = new pixi.Container();
    this.world.addChild(this.calendarLayer, this.trayLayer);
    const app = new pixi.Application();
    await app.init({
      backgroundAlpha: 0,
      antialias: true,
      resolution: Math.min(window.devicePixelRatio || 1, 2),
      autoDensity: true,
      // Size from host via resize()/ResizeObserver — avoid resizeTo fighting CSS.
    });
    this.app = app;
    // Keep #board-empty (Add track / Add cycle) as a sibling above the canvas.
    this.host.append(app.canvas);
    app.canvas.classList.add("plan-board-canvas");
    app.canvas.setAttribute("aria-label", "Plan calendar");
    app.stage.addChild(this.world);
    app.canvas.addEventListener("wheel", this.onWheel, { passive: false });
    window.addEventListener("resize", this.onResize);
    this.hostObserver = new ResizeObserver(() => {
      this.onResize();
    });
    this.hostObserver.observe(this.host);
    this.bus.subscribe("jumpToNow", () => {
      this.cameraY = 0;
      if (this.lastPaint !== null) this.paint(this.lastPaint);
    });
    this.bus.subscribe("trayDock", (intent) => {
      this.trayDock = intent.dock;
      if (this.lastPaint !== null) this.paint(this.lastPaint);
    });
    this.resize();
  }

  setFocusOpen(open: boolean): void {
    this.focusOpen = open;
    if (this.trayLayer !== null) this.trayLayer.visible = !open;
    // Mode CSS (chronometer ↔ calendar) may not have reflowed yet.
    this.scheduleRelayout();
  }

  /** Resize + repaint after host layout changes (Focus toggle, etc.). */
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
    if (
      this.app === null ||
      this.pixi === null ||
      this.calendarLayer === null ||
      this.trayLayer === null
    )
      return;
    this.resize();
    const width = Math.max(1, this.host.clientWidth || 320);
    const height = Math.max(1, this.host.clientHeight || 240);
    this.calendarLayer.removeChildren();
    this.trayLayer.removeChildren();

    const colors = boardColors();
    if (this.focusOpen) this.paintChronometer(input, width, height, colors);
    else this.paintFullCalendar(input, width, height, colors);

    this.trayLayer.visible = !this.focusOpen;
    if (!this.focusOpen) this.paintTray(input, width, height, colors);
  }

  private paintChronometer(
    input: BoardPaintInput,
    width: number,
    height: number,
    colors: BoardColors,
  ): void {
    const pixi = this.pixi;
    const calendarLayer = this.calendarLayer;
    if (pixi === null || calendarLayer === null) return;
    const currents = findCurrentCycles(input.tracks, input.nowMs);
    const tracks = input.tracks;
    if (tracks.length === 0) {
      const label = new pixi.Text({
        text: "No tracks yet",
        style: labelStyle(pixi, 12, colors.ink),
      });
      label.x = 8;
      label.y = 12;
      calendarLayer.addChild(label);
      return;
    }
    const gap = 4;
    const wellWidth = Math.max(
      12,
      (width - gap * (tracks.length + 1)) / tracks.length,
    );
    for (const [index, track] of tracks.entries()) {
      const x = gap + index * (wellWidth + gap);
      const well = new pixi.Graphics()
        .roundRect(x, 8, wellWidth, height - 16, 4)
        .fill({ color: colors.well });
      calendarLayer.addChild(well);
      const current = currents.find((row) => row.track === track.track);
      if (current === undefined) continue;
      const span = Math.max(1, current.endMs - current.startMs);
      const remain = Math.max(0, current.endMs - input.nowMs);
      const filled = 1 - remain / span;
      const fillHeight = (height - 16) * Math.min(1, Math.max(0, filled));
      const fill = new pixi.Graphics()
        .roundRect(x, 8 + (height - 16 - fillHeight), wellWidth, fillHeight, 4)
        .fill({ color: colors.rust, alpha: 0.55 });
      calendarLayer.addChild(fill);
      const nowMark = new pixi.Graphics()
        .rect(x, 8 + (height - 16) * (1 - remain / span) - 1, wellWidth, 2)
        .fill({ color: colors.red });
      calendarLayer.addChild(nowMark);
    }
  }

  private paintFullCalendar(
    input: BoardPaintInput,
    width: number,
    height: number,
    colors: BoardColors,
  ): void {
    const pixi = this.pixi;
    const calendarLayer = this.calendarLayer;
    if (pixi === null || calendarLayer === null) return;
    const trayH = Math.min(160, Math.floor(height * 0.28));
    const calendarTop = this.trayDock === "top" ? trayH : 0;
    const calendarHeight =
      height -
      (this.trayDock === "top" || this.trayDock === "bottom" ? trayH : 0);
    const tracks = input.tracks;
    const pad = 12;
    const trackCount = Math.max(1, tracks.length);
    const colW = (width - pad * 2) / trackCount;
    const pxPerMs = 1 / (6 * 60 * 60 * 1000);
    const centerY = calendarTop + calendarHeight / 2;

    const ground = new pixi.Graphics()
      .rect(0, calendarTop, width, calendarHeight)
      .fill({ color: colors.cream, alpha: 0.35 });
    calendarLayer.addChild(ground);

    if (tracks.length === 0) {
      const label = new pixi.Text({
        text: "Add a track to open the calendar",
        style: labelStyle(pixi, 14, colors.ink),
      });
      label.x = pad;
      label.y = centerY - 8;
      calendarLayer.addChild(label);
      return;
    }

    for (const [index, track] of tracks.entries()) {
      const x = pad + index * colW;
      const col = new pixi.Graphics()
        .rect(x, calendarTop, colW - 6, calendarHeight)
        .fill({ color: colors.well, alpha: 0.5 });
      calendarLayer.addChild(col);

      for (const cycle of track.cycles) {
        const bounds = cycleBoundsMs(cycle.interval);
        if (bounds === null) continue;
        const y0 =
          centerY + (bounds.startMs - input.nowMs) * pxPerMs - this.cameraY;
        const h = Math.max(18, (bounds.endMs - bounds.startMs) * pxPerMs);
        const cell = new pixi.Graphics()
          .roundRect(x + 4, y0, colW - 14, h, 3)
          .fill({ color: colors.cream })
          .stroke({ color: colors.ink, width: 1, alpha: 0.35 });
        cell.eventMode = "static";
        cell.cursor = "pointer";
        cell.hitArea = new pixi.Rectangle(x + 4, y0, colW - 14, h);
        const ended = bounds.endMs <= input.nowMs;
        if (ended) {
          cell.tint = colors.ended;
          cell.on("pointertap", () => {
            this.bus.publish({
              kind: "openCycleReview",
              cycle: cycle.cycle,
            });
          });
        }
        calendarLayer.addChild(cell);
        const label = new pixi.Text({
          text: shortId(cycle.cycle),
          style: labelStyle(pixi, 11, colors.ink),
        });
        label.x = x + 8;
        label.y = y0 + 4;
        calendarLayer.addChild(label);
      }

      const nowY = centerY - this.cameraY;
      const nowLine = new pixi.Graphics()
        .rect(x + 2, nowY - 1, colW - 10, 2)
        .fill({ color: colors.red });
      calendarLayer.addChild(nowLine);
    }
  }

  private paintTray(
    input: BoardPaintInput,
    width: number,
    height: number,
    colors: BoardColors,
  ): void {
    const pixi = this.pixi;
    const trayLayer = this.trayLayer;
    if (pixi === null || trayLayer === null) return;
    const trayH = Math.min(160, Math.floor(height * 0.28));
    const y0 = this.trayDock === "top" ? 0 : height - trayH;
    const bg = new pixi.Graphics()
      .rect(0, y0, width, trayH)
      .fill({ color: colors.cream })
      .stroke({ color: colors.rust, width: 2 });
    trayLayer.addChild(bg);

    const handle = new pixi.Graphics()
      .roundRect(width / 2 - 28, y0 + 6, 56, 8, 4)
      .fill({ color: colors.rust });
    handle.eventMode = "static";
    handle.cursor = "pointer";
    handle.on("pointertap", () => {
      this.bus.publish({
        kind: "trayDock",
        dock: this.trayDock === "top" ? "bottom" : "top",
      });
    });
    trayLayer.addChild(handle);

    const title = new pixi.Text({
      text: "Backlog tray",
      style: labelStyle(pixi, 13, colors.ink),
    });
    title.x = 12;
    title.y = y0 + 18;
    trayLayer.addChild(title);

    const scheduled = new Set(input.schedule.map((row) => row.goal));
    const unscheduled = [...input.goals.values()].filter(
      (goal) => !scheduled.has(goal.id),
    );
    const parentOf = new Map(
      input.parents.map((link) => [link.child, link.parent] as const),
    );
    unscheduled.sort((left, right) => {
      const lp = parentOf.get(left.id) ?? "";
      const rp = parentOf.get(right.id) ?? "";
      if (lp !== rp) return lp < rp ? -1 : 1;
      return left.title.localeCompare(right.title);
    });

    let x = 12;
    let y = y0 + 40;
    const chipW = 120;
    const chipH = 28;
    for (const goal of unscheduled) {
      if (y + chipH > y0 + trayH - 8) break;
      const chip = new pixi.Graphics()
        .roundRect(x, y, chipW, chipH, 4)
        .fill({ color: colors.well })
        .stroke({ color: colors.ink, width: 1 });
      chip.eventMode = "static";
      chip.cursor = "pointer";
      chip.on("pointertap", () => {
        this.bus.publish({ kind: "selectGoal", goal: goal.id });
      });
      trayLayer.addChild(chip);
      const label = new pixi.Text({
        text: truncate(goal.title || shortId(goal.id), 16),
        style: labelStyle(pixi, 12, colors.ink),
      });
      label.x = x + 6;
      label.y = y + 6;
      trayLayer.addChild(label);
      x += chipW + 8;
      if (x + chipW > width - 12) {
        x = 12;
        y += chipH + 6;
      }
    }

    if (unscheduled.length === 0) {
      const empty = new pixi.Text({
        text: "No unscheduled goals",
        style: labelStyle(pixi, 12, colors.ink),
      });
      empty.x = 12;
      empty.y = y0 + 48;
      trayLayer.addChild(empty);
    }
  }

  private readonly onWheel = (event: WheelEvent): void => {
    if (this.focusOpen) return;
    event.preventDefault();
    this.cameraY += event.deltaY;
    if (this.lastPaint !== null) this.paint(this.lastPaint);
  };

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
    this.hostObserver?.disconnect();
    this.hostObserver = null;
    window.removeEventListener("resize", this.onResize);
    this.app?.canvas.removeEventListener("wheel", this.onWheel);
    this.app?.destroy(true);
    this.app = null;
  }
}

function labelStyle(pixi: PixiModule, size: number, fill: number): TextStyle {
  return new pixi.TextStyle({
    fontFamily: "Nunito, sans-serif",
    fontSize: size,
    fill,
  });
}

function shortId(id: string): string {
  const slash = id.lastIndexOf("/");
  const tail = slash >= 0 ? id.slice(slash + 1) : id;
  return tail.slice(0, 8);
}

function truncate(value: string, max: number): string {
  if (value.length <= max) return value;
  return `${value.slice(0, max - 1)}…`;
}

function cycleBoundsMs(
  interval: CycleInterval,
): { startMs: number; endMs: number } | null {
  const startMs = resolveInstantMs(interval.startTime);
  const endMs = resolveInstantMs(interval.endTime);
  if (startMs === null || endMs === null) return null;
  return { startMs, endMs };
}
