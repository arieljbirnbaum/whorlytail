import type { DependencyEdge } from "../domain/dependencies.ts";
import { chronometerWells } from "../domain/focus.ts";
import type { GoalRecord } from "../domain/goals.ts";
import type { ParentLink } from "../domain/parents.ts";
import type { DueRow, SchedulePlacement } from "../domain/schedule.ts";
import type { WireTrackRow } from "../domain/tracks.ts";
import type { IntentBus } from "../intent/bus.ts";
import { cycleSpanLabel, trackLabel } from "../ui/labels.ts";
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
import {
  clampComponentScrollX,
  clampTrayScrollY,
  layoutTrayGraph,
  matchingGoalIds,
  stackComponents,
  TRAY_PAD,
  type TrayGraphLayout,
  trayContentHeight,
} from "./tray-layout.ts";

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
  readonly searchQuery: string;
  readonly searchFocusGoal: string | null;
  readonly selectedGoal: string | null;
  readonly reviewableCycles: ReadonlySet<string>;
};

const PAD_X = 12;
const PAD_Y = 10;
const COLUMN_GAP = 6;
const KEY_SCROLL_PX = 48;
const PAGE_SCROLL_FRACTION = 0.85;
const TRAY_FRACTION = 0.3;
const TRAY_MAX_HEIGHT = 220;
const TRAY_MIN_HEIGHT = 120;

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
  private unsubDock: (() => void) | null = null;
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
    const height = Math.max(1, this.host.clientHeight);
    const tray = trayBand(this.trayDock, width, height);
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
    const tray = trayBand(this.trayDock, width, height);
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
    const urgency = cssHex("--wt-urgency");
    const field = new pixi.Graphics()
      .rect(0, 0, width, height)
      .fill({ color: ground });
    world.addChild(field);

    if (this.focusOpen) {
      this.lastTrayLayout = null;
      this.paintChronometer(pixi, world, input, width, height, marigold, quiet);
      return;
    }

    const tray = trayBand(this.trayDock, width, height);
    const calendarTop = this.trayDock === "top" ? tray.height : 0;
    const calendarHeight = Math.max(1, height - tray.height);

    this.paintCalendar({
      pixi,
      world,
      input,
      width,
      calendarTop,
      calendarHeight,
      ink,
      marigold,
      quiet,
      surface,
      urgency,
    });
    this.paintTray({
      pixi,
      world,
      input,
      width,
      trayTop: tray.top,
      trayHeight: tray.height,
      ink,
      marigold,
      quiet,
      surface,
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
      const tray = trayBand(
        this.trayDock,
        input.trayWidth,
        Math.max(1, this.host.clientHeight),
      );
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

  private paintChronometer(
    pixi: PixiModule,
    world: Container,
    input: BoardPaintInput,
    width: number,
    height: number,
    marigold: number,
    quiet: number,
  ): void {
    const wells = chronometerWells({
      tracks: input.tracks,
      nowMs: input.nowMs,
    });
    if (wells.length === 0) {
      const label = new pixi.Text({
        text: "—",
        style: {
          fontFamily: "Nunito, sans-serif",
          fontSize: 11,
          fill: quiet,
        },
      });
      label.x = 6;
      label.y = 8;
      world.addChild(label);
      return;
    }

    const caption = 26;
    const pad = 6;
    const gap = 4;
    const innerWidth = Math.max(8, width - pad * 2);
    const wellHeight = Math.max(
      28,
      (height - caption - pad * 2 - gap * Math.max(0, wells.length - 1)) /
        Math.max(1, wells.length),
    );

    for (const [index, well] of wells.entries()) {
      const y = caption + pad + index * (wellHeight + gap);
      const tint = planTintAt(index);
      const frame = new pixi.Graphics()
        .roundRect(pad, y, innerWidth, wellHeight, 4)
        .fill({ color: tint, alpha: 0.14 });
      world.addChild(frame);

      if (well.elapsedFraction !== null) {
        const fillHeight = Math.max(2, wellHeight * well.elapsedFraction);
        const fill = new pixi.Graphics()
          .roundRect(
            pad,
            y + wellHeight - fillHeight,
            innerWidth,
            fillHeight,
            4,
          )
          .fill({ color: marigold, alpha: 0.85 });
        world.addChild(fill);
      }

      const nowY = y + wellHeight / 2;
      const mark = new pixi.Graphics()
        .rect(pad + 1, nowY - 1, Math.max(4, innerWidth - 2), 2)
        .fill({ color: marigold });
      world.addChild(mark);

      if (innerWidth >= 24) {
        const indexLabel = new pixi.Text({
          text: String(index + 1),
          style: {
            fontFamily: "Nunito, sans-serif",
            fontSize: 11,
            fontWeight: "700",
            fill: quiet,
          },
        });
        indexLabel.x = pad + 4;
        indexLabel.y = y + 3;
        world.addChild(indexLabel);
      }
    }
  }

  private paintCalendar(input: {
    readonly pixi: PixiModule;
    readonly world: Container;
    readonly input: BoardPaintInput;
    readonly width: number;
    readonly calendarTop: number;
    readonly calendarHeight: number;
    readonly ink: number;
    readonly marigold: number;
    readonly quiet: number;
    readonly surface: number;
    readonly urgency: number;
  }): void {
    const {
      pixi,
      world,
      input: paint,
      width,
      calendarTop,
      calendarHeight,
      ink,
      marigold,
      quiet,
      surface,
      urgency,
    } = input;
    const tracks = paint.tracks;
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
      label.y = calendarTop + calendarHeight / 2 - 10;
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
    const alignY = calendarTop + calendarHeight / 2;
    const viewedInstantMs = this.camera.viewedInstantMs;
    const viewportTop = calendarTop + PAD_Y;
    const viewportBottom = calendarTop + calendarHeight - PAD_Y;

    for (const [index, track] of tracks.entries()) {
      const column = columns[index];
      if (column === undefined || !column.visible) continue;
      const colInner = Math.max(24, column.width - COLUMN_GAP);
      const tint = planTintAt(index);
      const well = new pixi.Graphics()
        .roundRect(
          column.x,
          viewportTop,
          colInner,
          Math.max(8, calendarHeight - PAD_Y * 2),
          6,
        )
        .fill({ color: surface, alpha: 0.9 })
        .stroke({ width: 2, color: tint, alpha: 0.28 });
      world.addChild(well);
      const tintWash = new pixi.Graphics()
        .roundRect(
          column.x,
          viewportTop,
          colInner,
          Math.max(8, calendarHeight - PAD_Y * 2),
          6,
        )
        .fill({ color: tint, alpha: 0.08 });
      world.addChild(tintWash);

      const labels = rhythmLabels({
        rhythmMs: column.scale.rhythmMs,
        viewedInstantMs,
        alignY,
        pxPerMs: column.scale.pxPerMs,
        viewportTop,
        viewportBottom,
      });
      for (const tick of labels) {
        const y = instantToY({
          instantMs: tick.instantMs,
          viewedInstantMs,
          alignY,
          pxPerMs: column.scale.pxPerMs,
        });
        if (y < viewportTop || y > viewportBottom) continue;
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

      const nowY = instantToY({
        instantMs: paint.nowMs,
        viewedInstantMs,
        alignY,
        pxPerMs: column.scale.pxPerMs,
      });
      if (nowY >= viewportTop && nowY <= viewportBottom) {
        const nowMark = new pixi.Graphics()
          .rect(column.x + 4, nowY - 1, colInner - 8, 2)
          .fill({ color: marigold, alpha: 0.95 });
        world.addChild(nowMark);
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
        if (top + h < viewportTop || top > viewportBottom) continue;
        const ended = bounds.endMs <= paint.nowMs;
        const current =
          bounds.startMs <= paint.nowMs && paint.nowMs < bounds.endMs;
        const cycleId = cycle.cycle;
        const reviewable = paint.reviewableCycles.has(cycleId);
        const occupants = occupantsInCycle({
          cycle: cycleId,
          schedule: paint.schedule,
          goals: paint.goals,
        });
        const span = cycleSpanLabel({
          startMs: bounds.startMs,
          endMs: bounds.endMs,
          timeZone: paint.timeZone,
        });
        const heading = span;
        const group = new pixi.Container();
        group.eventMode = "static";
        group.cursor = "pointer";
        const cell = new pixi.Graphics()
          .roundRect(column.x + 10, top, colInner - 20, h, 6)
          .fill({ color: surface, alpha: ended ? 0.62 : 0.96 })
          .stroke({
            width: reviewable || current ? 2.5 : 1.5,
            color: reviewable
              ? urgency
              : current
                ? marigold
                : ended
                  ? quiet
                  : ink,
            alpha: reviewable ? 0.95 : current ? 0.9 : ended ? 0.45 : 0.28,
          });
        group.addChild(cell);
        group.on("pointertap", () => {
          if (ended) {
            this.bus.publish({ kind: "openCycleReview", cycle: cycleId });
            return;
          }
          this.bus.publish({ kind: "inspectCycle", cycle: cycleId });
        });
        const labelX = Math.max(column.x + 18, 14);
        const innerTextWidth = Math.max(48, colInner - 40);
        const labelY = Math.max(
          top + 10,
          Math.min(viewportTop + 36, top + h - 18),
        );
        const cellLabel = new pixi.Text({
          text: fitLine(heading, innerTextWidth),
          style: {
            fontFamily: "Nunito, sans-serif",
            fontSize: 13,
            fontWeight: "700",
            fill: ink,
          },
        });
        cellLabel.x = labelX;
        cellLabel.y = labelY;
        group.addChild(cellLabel);
        const lineHeight = 18;
        let lineY = labelY + 22;
        const bottomLimit = top + h - 8;
        let shown = 0;
        for (const occupant of occupants) {
          if (lineY + lineHeight > bottomLimit) break;
          const chip = new pixi.Graphics()
            .roundRect(labelX - 4, lineY - 1, innerTextWidth, lineHeight - 2, 4)
            .fill({ color: marigold, alpha: 0.2 });
          chip.eventMode = "static";
          chip.cursor = "pointer";
          const goalId = occupant.id;
          chip.on("pointertap", (event) => {
            event.stopPropagation();
            this.bus.publish({ kind: "selectGoal", goal: goalId });
            this.bus.publish({ kind: "openGoalEdit", goal: goalId });
          });
          group.addChild(chip);
          const line = new pixi.Text({
            text: fitLine(occupant.title, innerTextWidth - 8),
            style: {
              fontFamily: "Nunito, sans-serif",
              fontSize: 12,
              fill: ink,
            },
          });
          line.x = labelX;
          line.y = lineY;
          group.addChild(line);
          lineY += lineHeight;
          shown += 1;
        }
        if (occupants.length > shown && lineY + 14 <= bottomLimit) {
          const more = new pixi.Text({
            text: `+${String(occupants.length - shown)} more`,
            style: {
              fontFamily: "Nunito, sans-serif",
              fontSize: 11,
              fill: quiet,
            },
          });
          more.x = labelX;
          more.y = lineY;
          group.addChild(more);
        } else if (occupants.length === 0 && labelY + 34 <= top + h) {
          const empty = new pixi.Text({
            text: "No goals yet",
            style: {
              fontFamily: "Nunito, sans-serif",
              fontSize: 12,
              fill: quiet,
            },
          });
          empty.x = labelX;
          empty.y = labelY + 18;
          group.addChild(empty);
        }
        world.addChild(group);
      }

      const headerX = Math.max(column.x + 8, 8);
      const header = new pixi.Graphics()
        .roundRect(
          headerX,
          viewportTop + 6,
          Math.max(72, Math.min(colInner - 16, 148)),
          22,
          6,
        )
        .fill({ color: surface, alpha: 0.96 })
        .stroke({ width: 1, color: tint, alpha: 0.4 });
      world.addChild(header);
      const headerText = new pixi.Text({
        text: trackLabel(index),
        style: {
          fontFamily: "Nunito, sans-serif",
          fontSize: 12,
          fontWeight: "700",
          fill: ink,
        },
      });
      headerText.x = headerX + 8;
      headerText.y = viewportTop + 9;
      world.addChild(headerText);
    }

    const align = new pixi.Graphics()
      .rect(PAD_X, alignY - 1, Math.max(4, width - PAD_X * 2), 2)
      .fill({ color: quiet, alpha: 0.45 });
    world.addChild(align);
    const viewedX = Math.max(18, width - 86);
    const viewedY = Math.min(
      Math.max(alignY - 22, viewportTop + 8),
      viewportBottom - 22,
    );
    const viewedPill = new pixi.Graphics()
      .roundRect(viewedX - 8, viewedY - 3, 64, 18, 9)
      .fill({ color: surface, alpha: 0.96 })
      .stroke({ width: 1, color: quiet, alpha: 0.35 });
    world.addChild(viewedPill);
    const alignHint = new pixi.Text({
      text: "Viewed",
      style: {
        fontFamily: "Nunito, sans-serif",
        fontSize: 11,
        fontWeight: "700",
        fill: ink,
      },
    });
    alignHint.x = viewedX;
    alignHint.y = viewedY;
    world.addChild(alignHint);
  }

  private paintTray(input: {
    readonly pixi: PixiModule;
    readonly world: Container;
    readonly input: BoardPaintInput;
    readonly width: number;
    readonly trayTop: number;
    readonly trayHeight: number;
    readonly ink: number;
    readonly marigold: number;
    readonly quiet: number;
    readonly surface: number;
  }): void {
    const {
      pixi,
      world,
      input: paint,
      width,
      trayTop,
      trayHeight,
      ink,
      marigold,
      quiet,
      surface,
    } = input;

    const layout = layoutTrayGraph({
      goals: paint.goals,
      parents: paint.parents,
      blocks: paint.blocks,
      schedule: paint.schedule,
    });
    this.lastTrayLayout = layout;
    this.trayScrollY = clampTrayScrollY({
      scrollY: this.trayScrollY,
      contentHeight: trayContentHeight({
        components: layout.components,
        trayWidth: width,
      }),
      trayHeight,
    });

    const bg = new pixi.Graphics()
      .rect(0, trayTop, width, trayHeight)
      .fill({ color: surface, alpha: 0.94 });
    world.addChild(bg);

    const rimY =
      this.trayDock === "bottom" ? trayTop : trayTop + trayHeight - 1;
    const rim = new pixi.Graphics()
      .rect(0, rimY, width, 1)
      .fill({ color: ink, alpha: 0.12 });
    world.addChild(rim);

    const handleY =
      this.trayDock === "bottom" ? trayTop + 6 : trayTop + trayHeight - 14;
    const handle = new pixi.Graphics()
      .roundRect(width / 2 - 28, handleY, 56, 8, 4)
      .fill({ color: quiet, alpha: 0.55 });
    handle.eventMode = "static";
    handle.cursor = "pointer";
    handle.on("pointertap", () => {
      this.bus.publish({
        kind: "trayDock",
        dock: this.trayDock === "top" ? "bottom" : "top",
      });
    });
    world.addChild(handle);

    const matches = new Set(
      matchingGoalIds({
        goals: paint.goals,
        schedule: paint.schedule,
        query: paint.searchQuery,
      }),
    );

    if (layout.components.length === 0) {
      const empty = new pixi.Text({
        text: "No goals yet — use + to add one.",
        style: {
          fontFamily: "Nunito, sans-serif",
          fontSize: 13,
          fill: quiet,
        },
      });
      empty.x = TRAY_PAD;
      empty.y =
        this.trayDock === "bottom" ? trayTop + 28 : trayTop + trayHeight - 36;
      world.addChild(empty);
      return;
    }

    const clip = new pixi.Container();
    clip.x = 0;
    clip.y = trayTop;
    const mask = new pixi.Graphics()
      .rect(0, 0, width, trayHeight)
      .fill({ color: 0xffffff });
    clip.addChild(mask);
    clip.mask = mask;
    world.addChild(clip);

    const rects = stackComponents({
      components: layout.components,
      dock: this.trayDock,
      trayTop: 0,
      trayHeight,
      scrollY: this.trayScrollY,
      scrollXByComponent: this.componentScrollX,
      trayWidth: width,
    });

    for (const component of layout.components) {
      if (component.levelCount < 2) continue;
      for (let level = 0; level < component.levelCount - 1; level += 1) {
        const leftNodes = component.nodes.filter(
          (node) => node.level === level,
        );
        const rightNodes = component.nodes.filter(
          (node) => node.level === level + 1,
        );
        for (const child of rightNodes) {
          const parentId = paint.parents.find(
            (link) => link.child === child.goal,
          )?.parent;
          if (parentId === undefined) continue;
          if (!leftNodes.some((node) => node.goal === parentId)) continue;
          const from = rects.find((rect) => rect.goal === parentId);
          const to = rects.find((rect) => rect.goal === child.goal);
          if (from === undefined || to === undefined) continue;
          const stem = new pixi.Graphics()
            .moveTo(from.x + from.width, from.y + from.height / 2)
            .lineTo(to.x, to.y + to.height / 2)
            .stroke({ width: 1.5, color: quiet, alpha: 0.35 });
          clip.addChild(stem);
        }
      }
    }

    for (const rect of rects) {
      if (rect.y + rect.height < 0 || rect.y > trayHeight) continue;
      const record = paint.goals.get(rect.goal);
      const title =
        record === undefined || record.title.trim().length === 0
          ? shortId(rect.goal)
          : record.title;
      const isFocus = paint.searchFocusGoal === rect.goal;
      const isMatch = matches.has(rect.goal);
      const isSelected = paint.selectedGoal === rect.goal;
      const strokeColor = isFocus || isSelected ? marigold : ink;
      const strokeAlpha = isFocus
        ? 0.95
        : isMatch
          ? 0.7
          : isSelected
            ? 0.8
            : 0.2;
      const chip = new pixi.Graphics()
        .roundRect(rect.x, rect.y, rect.width, rect.height, 4)
        .fill({
          color: isMatch || isFocus ? marigold : surface,
          alpha: isFocus ? 0.35 : isMatch ? 0.22 : 0.98,
        })
        .stroke({
          width: isFocus || isSelected ? 2 : 1,
          color: strokeColor,
          alpha: strokeAlpha,
        });
      chip.eventMode = "static";
      chip.cursor = "pointer";
      const goalId = rect.goal;
      chip.on("pointertap", () => {
        this.bus.publish({ kind: "selectGoal", goal: goalId });
        this.bus.publish({ kind: "openGoalEdit", goal: goalId });
      });
      clip.addChild(chip);
      const label = new pixi.Text({
        text: truncate(title, charsForWidth(rect.width)),
        style: {
          fontFamily: "Nunito, sans-serif",
          fontSize: 13,
          fill: ink,
        },
      });
      label.x = rect.x + 10;
      label.y = rect.y + 8;
      clip.addChild(label);
    }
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
    this.unsubDock?.();
    this.unsubDock = null;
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

function trayBand(
  dock: "top" | "bottom",
  _width: number,
  height: number,
): { readonly top: number; readonly height: number } {
  const trayHeight = Math.min(
    TRAY_MAX_HEIGHT,
    Math.max(TRAY_MIN_HEIGHT, Math.floor(height * TRAY_FRACTION)),
  );
  return {
    top: dock === "top" ? 0 : height - trayHeight,
    height: trayHeight,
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

function planTintAt(index: number): number {
  const names = [
    "--wt-plan-tint-0",
    "--wt-plan-tint-1",
    "--wt-plan-tint-2",
    "--wt-plan-tint-3",
  ] as const;
  const name = names[index % names.length];
  if (name === undefined) return cssHex("--wt-plan-tint-0");
  return cssHex(name);
}

function occupantsInCycle(input: {
  readonly cycle: string;
  readonly schedule: readonly SchedulePlacement[];
  readonly goals: ReadonlyMap<string, GoalRecord>;
}): readonly { readonly id: string; readonly title: string }[] {
  const rows: { readonly id: string; readonly title: string }[] = [];
  for (const placement of input.schedule) {
    if (placement.cycle !== input.cycle) continue;
    const record = input.goals.get(placement.goal);
    const title =
      record === undefined || record.title.trim().length === 0
        ? "Untitled goal"
        : record.title;
    rows.push({ id: placement.goal, title });
  }
  rows.sort((left, right) => left.title.localeCompare(right.title));
  return rows;
}

function fitLine(value: string, width: number): string {
  return truncate(value, charsForWidth(width));
}

function charsForWidth(width: number): number {
  return Math.max(10, Math.floor((width - 16) / 7));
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
