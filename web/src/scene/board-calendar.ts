import type { IntentBus } from "../intent/bus.ts";
import {
  cycleSpanLabel,
  formatNowLabel,
  formatTrackScaleLabel,
} from "../ui/labels.ts";
import {
  type BoardPaintInput,
  COLUMN_GAP,
  calendarPadLeft,
  fitLine,
  occupantsInCycle,
  PAD_X,
  PAD_Y,
  type PixiContainer,
  type PixiModule,
  planTintForTrack,
} from "./board-paint-helpers.ts";
import type { CalendarHitLayout } from "./calendar-hits.ts";
import {
  type PlanDueAnchor,
  type PlanSignals,
  type PlanTensionEdge,
  type PlanUbTarget,
  ubTrackerPinX,
} from "./plan-signals.ts";
import {
  type CalendarCamera,
  centeredTrackIndex,
  cycleBoundsMs,
  cycleLabelFrame,
  instantToY,
  isMobileCalendarViewport,
  type layoutCalendarTracks,
  MIN_CYCLE_LABEL_WIDTH_PX,
  MOBILE_SCALE_CHROME_HEIGHT_PX,
  type NowEdgeTick,
  nowPolyline,
  rhythmLabels,
} from "./projection.ts";

type Container = PixiContainer;

export type SceneRect = {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
};

export type OccupantHit = {
  readonly goal: string;
  readonly cycle: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
};

export type CalendarPaintResult = {
  readonly camera: CalendarCamera;
  readonly cycleHits: readonly SceneRect[];
  readonly occupantHits: readonly OccupantHit[];
  readonly columns: ReturnType<typeof layoutCalendarTracks>["columns"];
  readonly nowTick: { readonly x: number; readonly y: number } | null;
  readonly scaleLabel: string;
  readonly leftPeek: string;
  readonly rightPeek: string;
  readonly pagerDotXs: readonly number[];
  readonly trackSwitchHits: readonly TrackSwitchHit[];
};

export type TrackSwitchHit = {
  readonly index: number;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
};

export function paintCalendarLayer(input: {
  readonly layout: CalendarHitLayout;
  readonly bus: IntentBus;
  readonly pixi: PixiModule;
  readonly world: Container;
  readonly paint: BoardPaintInput;
  readonly width: number;
  readonly calendarTop: number;
  readonly calendarHeight: number;
  readonly ink: number;
  readonly marigold: number;
  readonly quiet: number;
  readonly surface: number;
  readonly urgency: number;
  readonly onNowTick: () => void;
  readonly onTrackSelect: (index: number) => void;
  readonly onCycleActivate: (cycle: string, ended: boolean) => void;
  readonly onUbActivate: (target: PlanUbTarget) => void;
  readonly onSceneActivate: () => void;
  readonly didDrag: () => boolean;
  readonly ground: number;
  readonly signals: PlanSignals;
  readonly selectedCycle: string | null;
  readonly selectedGoal: string | null;
}): CalendarPaintResult {
  const {
    bus,
    pixi,
    world,
    paint,
    width,
    calendarTop,
    calendarHeight,
    ink,
    marigold,
    quiet,
    surface,
    urgency,
    onNowTick,
    onTrackSelect,
    onCycleActivate,
    onUbActivate,
    onSceneActivate,
    didDrag,
    ground,
  } = input;
  const padLeft = calendarPadLeft(width);
  const layout = input.layout;
  const camera = layout.camera;
  const tracks = layout.tracks;
  const columns = layout.columns;
  if (tracks.length === 0) {
    return {
      camera,
      cycleHits: [],
      occupantHits: [],
      columns,
      nowTick: null,
      scaleLabel: "",
      leftPeek: "",
      rightPeek: "",
      pagerDotXs: [],
      trackSwitchHits: [],
    };
  }
  const layer = new pixi.Container();
  const alignY = layout.alignY;
  const viewedInstantMs = camera.viewedInstantMs;
  const mobileChrome =
    isMobileCalendarViewport(width) && tracks.length > 1
      ? MOBILE_SCALE_CHROME_HEIGHT_PX
      : 0;
  const topInset = PAD_Y + mobileChrome;
  const viewportTop = calendarTop + topInset;
  const viewportBottom = calendarTop + calendarHeight - PAD_Y;
  const calendarBottom = calendarTop + calendarHeight;
  const mask = new pixi.Graphics()
    .rect(0, viewportTop, width, Math.max(8, viewportBottom - viewportTop))
    .fill({ color: 0xffffff });
  layer.addChild(mask);
  layer.mask = mask;
  world.addChild(layer);
  const textRects: SceneRect[] = [];
  const cycleHits: SceneRect[] = [];
  const focusIndex = centeredTrackIndex({
    columns,
    viewportWidth: width,
    padLeft,
    padRight: PAD_X,
  });
  const occupantHits: OccupantHit[] = [];
  const cycleScreens = new Map<string, CycleScreen>();

  for (const [index, track] of tracks.entries()) {
    const column = columns[index];
    if (column === undefined || !column.visible) continue;
    const colInner = Math.max(24, column.width - COLUMN_GAP);
    const visibleLeft = Math.max(column.x, padLeft);
    const visibleRight = Math.min(column.x + colInner, width - PAD_X);
    const peekColumn =
      mobileChrome > 0 &&
      index !== focusIndex &&
      visibleRight - visibleLeft < 72;
    const tint = planTintForTrack(paint.planId, index);
    const well = new pixi.Graphics()
      .roundRect(
        column.x,
        viewportTop,
        colInner,
        Math.max(8, calendarHeight - topInset - PAD_Y),
        6,
      )
      .fill({ color: surface, alpha: 0.9 })
      .stroke({ width: 2, color: tint, alpha: 0.28 });
    layer.addChild(well);
    const tintWash = new pixi.Graphics()
      .roundRect(
        column.x,
        viewportTop,
        colInner,
        Math.max(8, calendarHeight - topInset - PAD_Y),
        6,
      )
      .fill({ color: tint, alpha: 0.08 });
    layer.addChild(tintWash);

    const labels = rhythmLabels({
      rhythmMs: column.scale.rhythmMs,
      viewedInstantMs,
      alignY,
      pxPerMs: column.scale.pxPerMs,
      viewportTop,
      viewportBottom,
      timeZone: paint.timeZone,
    });
    for (const tick of labels) {
      const y = instantToY({
        instantMs: tick.instantMs,
        viewedInstantMs,
        alignY,
        pxPerMs: column.scale.pxPerMs,
      });
      if (y < viewportTop || y > viewportBottom) continue;
      if (peekColumn) continue;
      const rule = new pixi.Graphics()
        .rect(column.x + 4, y, colInner - 8, 1)
        .fill({ color: quiet, alpha: 0.18 });
      layer.addChild(rule);
      const tickLabel = new pixi.Text({
        text: tick.text,
        style: {
          fontFamily: "Nunito, sans-serif",
          fontSize: 10,
          fill: quiet,
        },
      });
      const visibleWidth = visibleRight - visibleLeft;
      const tickX = Math.max(column.x + 8, padLeft + 4);
      const tickFits =
        visibleWidth >= 72 &&
        tickX + tickLabel.width <= visibleRight - 4 &&
        tickX + 8 < column.x + colInner;
      if (tickFits) {
        tickLabel.x = tickX;
        tickLabel.y = y + 2;
        layer.addChild(tickLabel);
      } else {
        tickLabel.destroy();
      }
    }

    const nowY = instantToY({
      instantMs: paint.nowMs,
      viewedInstantMs,
      alignY,
      pxPerMs: column.scale.pxPerMs,
    });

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
      const cellLeft = column.x + 10;
      const cellRight = column.x + colInner - 10;
      const hitLeft = Math.max(cellLeft, padLeft);
      const hitRight = Math.min(cellRight, width - PAD_X);
      const hitTop = Math.max(top, viewportTop);
      const hitBottom = Math.min(top + h, calendarBottom);
      const hiddenByGutter = hitRight <= hitLeft || peekColumn;
      cycleScreens.set(cycleId, {
        cycle: cycleId,
        track: track.track,
        x: column.x + 10,
        y: top,
        width: colInner - 20,
        height: h,
        columnX: column.x,
        colInner,
        pxPerMs: column.scale.pxPerMs,
      });
      if (top + h < viewportTop || top > viewportBottom) continue;
      if (!hiddenByGutter && hitBottom > hitTop) {
        cycleHits.push({
          x: hitLeft,
          y: hitTop,
          width: hitRight - hitLeft,
          height: hitBottom - hitTop,
        });
      }
      const group = new pixi.Container();
      group.eventMode = hiddenByGutter ? "none" : "static";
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
      if (input.selectedCycle === cycleId) {
        const ring = new pixi.Graphics()
          .roundRect(column.x + 8, top - 2, colInner - 16, h + 4, 7)
          .stroke({ width: 2.4, color: marigold, alpha: 0.95 });
        group.addChild(ring);
      }
      group.addChild(cell);
      group.on("pointertap", () => {
        if (didDrag()) return;
        onSceneActivate();
        onCycleActivate(cycleId, ended);
      });
      const frame = cycleLabelFrame({
        columnX: column.x,
        colInner,
        padLeft,
      });
      const labelX = frame.labelX;
      const innerTextWidth = frame.innerTextWidth;
      const showLabels = innerTextWidth >= MIN_CYCLE_LABEL_WIDTH_PX;
      let labelY = Math.max(top + 10, Math.min(viewportTop + 36, top + h - 18));
      labelY = shiftBelowNow({
        y: labelY,
        height: 16,
        nowY,
        bottomLimit: top + h - 8,
      });
      if (showLabels) {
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
        textRects.push({
          x: labelX,
          y: labelY,
          width: innerTextWidth,
          height: 16,
        });
        group.addChild(cellLabel);
      }
      const lineHeight = 18;
      let lineY = labelY + 22;
      const bottomLimit = top + h - 8;
      let shown = 0;
      if (showLabels) {
        for (const occupant of occupants) {
          lineY = shiftBelowNow({
            y: lineY,
            height: lineHeight,
            nowY,
            bottomLimit,
          });
          if (lineY + lineHeight > bottomLimit) break;
          const chipLeft = Math.max(labelX - 4, visibleLeft + 2);
          const chipWidth = Math.max(
            8,
            Math.min(innerTextWidth, visibleRight - chipLeft - 2),
          );
          const chip = new pixi.Graphics()
            .roundRect(chipLeft, lineY - 1, chipWidth, lineHeight - 2, 4)
            .fill({
              color: marigold,
              alpha: input.selectedGoal === occupant.id ? 0.38 : 0.2,
            });
          chip.eventMode = hiddenByGutter ? "none" : "static";
          chip.cursor = "pointer";
          const goalId = occupant.id;
          chip.on("pointertap", (event) => {
            event.stopPropagation();
            if (didDrag()) return;
            onSceneActivate();
            bus.publish({ kind: "selectGoal", goal: goalId });
            bus.publish({ kind: "openGoalEdit", goal: goalId });
          });
          textRects.push({
            x: chipLeft,
            y: lineY - 1,
            width: chipWidth,
            height: lineHeight - 2,
          });
          occupantHits.push({
            goal: goalId,
            cycle: cycleId,
            x: chipLeft,
            y: lineY - 1,
            width: chipWidth,
            height: lineHeight - 2,
          });
          group.addChild(chip);
          const line = new pixi.Text({
            text: fitLine(occupant.title, Math.max(0, chipWidth - 8)),
            style: {
              fontFamily: "Nunito, sans-serif",
              fontSize: 12,
              fontStyle: occupant.untitled ? "italic" : "normal",
              fontWeight: occupant.untitled ? "500" : "normal",
              fill: occupant.untitled ? quiet : ink,
            },
          });
          line.x = chipLeft + 4;
          line.y = lineY;
          group.addChild(line);
          lineY += lineHeight;
          shown += 1;
        }
      }
      if (showLabels && occupants.length > shown && lineY + 14 <= bottomLimit) {
        const more = new pixi.Text({
          text: `+${String(occupants.length - shown)} more`,
          style: {
            fontFamily: "Nunito, sans-serif",
            fontSize: 11,
            fill: quiet,
          },
        });
        more.x = Math.max(labelX, visibleLeft + 2);
        more.y = lineY;
        group.addChild(more);
      } else if (
        showLabels &&
        occupants.length === 0 &&
        labelY + 34 <= top + h
      ) {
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
      layer.addChild(group);
    }
  }

  paintAlignHairline({
    pixi,
    world: layer,
    width,
    alignY,
    quiet,
    padLeft,
  });

  let scaleLabel = "";
  let leftPeek = "";
  let rightPeek = "";
  let pagerDotXs: readonly number[] = [];
  let trackSwitchHits: readonly TrackSwitchHit[] = [];
  if (mobileChrome > 0) {
    const chrome = paintMobileScaleChrome({
      pixi,
      world: layer,
      columns,
      width,
      calendarTop,
      calendarHeight,
      padLeft,
      quiet,
      ink,
      surface,
      onTrackSelect,
      didDrag,
    });
    scaleLabel = chrome.scaleLabel;
    leftPeek = chrome.leftPeek;
    rightPeek = chrome.rightPeek;
    pagerDotXs = chrome.pagerDotXs;
    trackSwitchHits = chrome.trackSwitchHits;
  }
  const edgeTickTop =
    mobileChrome > 0 ? calendarTop + mobileChrome + 14 : viewportTop;
  const polyline = nowPolyline({
    columns,
    nowMs: paint.nowMs,
    viewedInstantMs,
    alignY,
    viewportTop,
    viewportBottom,
    columnGap: COLUMN_GAP,
    viewportWidth: width,
    padRight: PAD_X,
    edgeTickTop,
  });
  paintNowPolyline({
    pixi,
    world: layer,
    polyline,
    marigold,
    surface,
    nowMs: paint.nowMs,
    timeZone: paint.timeZone,
    onNowTick,
    didDrag,
    textRects,
    calendarTop,
    calendarHeight,
    ground,
    padLeft,
  });
  const tick = polyline.edgeTick;
  paintPlanSignals({
    pixi,
    world: layer,
    paint,
    columns,
    cycleScreens,
    viewedInstantMs,
    alignY,
    viewportTop,
    viewportBottom,
    width,
    quiet,
    surface,
    urgency,
    onUbActivate,
    didDrag,
    signals: input.signals,
    nowTick: polyline.edgeTick,
    calendarTop,
    calendarHeight,
    padLeft,
  });
  return {
    camera,
    cycleHits,
    occupantHits,
    columns,
    nowTick: tick === null ? null : { x: tick.x, y: tick.y },
    scaleLabel,
    leftPeek,
    rightPeek,
    pagerDotXs,
    trackSwitchHits,
  };
}

function paintMobileScaleChrome(input: {
  readonly pixi: PixiModule;
  readonly world: Container;
  readonly columns: ReturnType<typeof layoutCalendarTracks>["columns"];
  readonly width: number;
  readonly calendarTop: number;
  readonly calendarHeight: number;
  readonly padLeft: number;
  readonly quiet: number;
  readonly ink: number;
  readonly surface: number;
  readonly onTrackSelect: (index: number) => void;
  readonly didDrag: () => boolean;
}): {
  readonly scaleLabel: string;
  readonly leftPeek: string;
  readonly rightPeek: string;
  readonly pagerDotXs: readonly number[];
  readonly trackSwitchHits: readonly TrackSwitchHit[];
} {
  const focusIndex = centeredTrackIndex({
    columns: input.columns,
    viewportWidth: input.width,
    padLeft: input.padLeft,
    padRight: PAD_X,
  });
  const focused = input.columns[focusIndex];
  if (focused === undefined) {
    return {
      scaleLabel: "",
      leftPeek: "",
      rightPeek: "",
      pagerDotXs: [],
      trackSwitchHits: [],
    };
  }
  const trackSwitchHits: TrackSwitchHit[] = [];

  const backing = new input.pixi.Graphics()
    .rect(
      input.padLeft,
      input.calendarTop,
      Math.max(1, input.width - input.padLeft - PAD_X),
      MOBILE_SCALE_CHROME_HEIGHT_PX,
    )
    .fill({ color: input.surface, alpha: 0.92 });
  input.world.addChild(backing);

  let leftPeek = "";
  const left = input.columns[focusIndex - 1];
  if (left?.visible) {
    leftPeek = formatTrackScaleLabel(left.scale.rhythmMs);
    const leftHit = paintTrackSwitchTarget({
      pixi: input.pixi,
      world: input.world,
      text: `← ${leftPeek}`,
      x: input.padLeft + 4,
      y: input.calendarTop + 2,
      fill: input.quiet,
      index: focusIndex - 1,
      alignRight: false,
      minX: input.padLeft,
      onTrackSelect: input.onTrackSelect,
      didDrag: input.didDrag,
    });
    trackSwitchHits.push(leftHit);
  }

  let rightPeek = "";
  const right = input.columns[focusIndex + 1];
  if (right?.visible) {
    rightPeek = formatTrackScaleLabel(right.scale.rhythmMs);
    const rightHit = paintTrackSwitchTarget({
      pixi: input.pixi,
      world: input.world,
      text: `${rightPeek} →`,
      x: input.width - PAD_X - 4,
      y: input.calendarTop + 2,
      fill: input.quiet,
      index: focusIndex + 1,
      alignRight: true,
      minX: input.padLeft,
      onTrackSelect: input.onTrackSelect,
      didDrag: input.didDrag,
    });
    trackSwitchHits.push(rightHit);
  }

  const scaleLabel = formatTrackScaleLabel(focused.scale.rhythmMs);
  const name = new input.pixi.Text({
    text: scaleLabel,
    style: {
      fontFamily: "Nunito, sans-serif",
      fontSize: 11,
      fontWeight: "700",
      fill: input.ink,
    },
  });
  const dotsWidth = input.columns.length * 10;
  const clusterWidth = dotsWidth + 8 + name.width;
  const clusterX = focused.x + focused.width / 2 - clusterWidth / 2;
  const pagerDotXs: number[] = [];
  for (const [index] of input.columns.entries()) {
    pagerDotXs.push(clusterX + index * 10 + 3);
    const hit = new input.pixi.Container();
    hit.eventMode = "static";
    hit.cursor = "pointer";
    hit.x = clusterX + index * 10;
    hit.y = input.calendarTop;
    const pad = new input.pixi.Graphics()
      .rect(0, 0, 10, MOBILE_SCALE_CHROME_HEIGHT_PX)
      .fill({ color: input.surface, alpha: 0.01 });
    hit.addChild(pad);
    const dot = new input.pixi.Graphics().circle(3, 12, 3).fill({
      color: index === focusIndex ? input.ink : input.quiet,
      alpha: index === focusIndex ? 0.85 : 0.35,
    });
    hit.addChild(dot);
    const trackIndex = index;
    hit.on("pointertap", (event) => {
      event.stopPropagation();
      if (input.didDrag()) return;
      input.onTrackSelect(trackIndex);
    });
    input.world.addChild(hit);
    trackSwitchHits.push({
      index,
      x: hit.x,
      y: hit.y,
      width: 10,
      height: MOBILE_SCALE_CHROME_HEIGHT_PX,
    });
  }
  name.x = clusterX + dotsWidth + 8;
  name.y = input.calendarTop + 4;
  input.world.addChild(name);
  for (const [index, column] of input.columns.entries()) {
    if (index === focusIndex || !column.visible) continue;
    const colInner = Math.max(24, column.width - COLUMN_GAP);
    const visibleLeft = Math.max(column.x, input.padLeft);
    const visibleRight = Math.min(column.x + colInner, input.width - PAD_X);
    if (visibleRight <= visibleLeft) continue;
    const peekHit = new input.pixi.Container();
    peekHit.eventMode = "static";
    peekHit.cursor = "pointer";
    peekHit.x = visibleLeft;
    peekHit.y = input.calendarTop + MOBILE_SCALE_CHROME_HEIGHT_PX;
    const peekWidth = visibleRight - visibleLeft;
    const peekHeight = Math.max(
      1,
      input.calendarHeight - MOBILE_SCALE_CHROME_HEIGHT_PX,
    );
    const pad = new input.pixi.Graphics()
      .rect(0, 0, peekWidth, peekHeight)
      .fill({ color: input.surface, alpha: 0.01 });
    peekHit.addChild(pad);
    const trackIndex = index;
    peekHit.on("pointertap", (event) => {
      event.stopPropagation();
      if (input.didDrag()) return;
      input.onTrackSelect(trackIndex);
    });
    input.world.addChild(peekHit);
    trackSwitchHits.push({
      index,
      x: peekHit.x,
      y: peekHit.y,
      width: peekWidth,
      height: peekHeight,
    });
  }
  return { scaleLabel, leftPeek, rightPeek, pagerDotXs, trackSwitchHits };
}

function paintTrackSwitchTarget(input: {
  readonly pixi: PixiModule;
  readonly world: Container;
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly fill: number;
  readonly index: number;
  readonly alignRight: boolean;
  readonly minX: number;
  readonly onTrackSelect: (index: number) => void;
  readonly didDrag: () => boolean;
}): TrackSwitchHit {
  const hit = new input.pixi.Container();
  hit.eventMode = "static";
  hit.cursor = "pointer";
  hit.y = input.y;
  const label = new input.pixi.Text({
    text: input.text,
    style: {
      fontFamily: "Nunito, sans-serif",
      fontSize: 10,
      fill: input.fill,
    },
  });
  label.alpha = 0.72;
  const hitWidth = Math.max(28, label.width);
  hit.x = input.alignRight ? Math.max(input.minX, input.x - hitWidth) : input.x;
  const pad = new input.pixi.Graphics()
    .rect(0, 0, hitWidth, MOBILE_SCALE_CHROME_HEIGHT_PX - 2)
    .fill({ color: 0xffffff, alpha: 0.01 });
  hit.addChild(pad);
  hit.addChild(label);
  hit.on("pointertap", (event) => {
    event.stopPropagation();
    if (input.didDrag()) return;
    input.onTrackSelect(input.index);
  });
  input.world.addChild(hit);
  return {
    index: input.index,
    x: hit.x,
    y: hit.y,
    width: hitWidth,
    height: MOBILE_SCALE_CHROME_HEIGHT_PX - 2,
  };
}

type CycleScreen = {
  readonly cycle: string;
  readonly track: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly columnX: number;
  readonly colInner: number;
  readonly pxPerMs: number;
};

function paintPlanSignals(input: {
  readonly pixi: PixiModule;
  readonly world: Container;
  readonly paint: BoardPaintInput;
  readonly columns: ReturnType<typeof layoutCalendarTracks>["columns"];
  readonly cycleScreens: ReadonlyMap<string, CycleScreen>;
  readonly viewedInstantMs: number;
  readonly alignY: number;
  readonly viewportTop: number;
  readonly viewportBottom: number;
  readonly width: number;
  readonly quiet: number;
  readonly surface: number;
  readonly urgency: number;
  readonly onUbActivate: (target: PlanUbTarget) => void;
  readonly didDrag: () => boolean;
  readonly signals: PlanSignals;
  readonly nowTick: NowEdgeTick | null;
  readonly calendarTop: number;
  readonly calendarHeight: number;
  readonly padLeft: number;
}): void {
  const columnByTrack = new Map(
    input.columns.map((column) => [column.track, column]),
  );
  const dues: readonly PlanDueAnchor[] = input.signals.dues;
  for (const anchor of dues) {
    const column = columnByTrack.get(anchor.track);
    const cycle = input.cycleScreens.get(anchor.cycle);
    if (column === undefined || cycle === undefined) continue;
    const dueY = instantToY({
      instantMs: anchor.dueMs,
      viewedInstantMs: input.viewedInstantMs,
      alignY: input.alignY,
      pxPerMs: column.scale.pxPerMs,
    });
    if (dueY < input.viewportTop - 8 || dueY > input.viewportBottom + 8) {
      continue;
    }
    const pinX = column.x + 8;
    const pinColor = anchor.strain ? input.urgency : input.quiet;
    const pin = new input.pixi.Graphics()
      .moveTo(pinX, dueY - 5)
      .lineTo(pinX + 5, dueY)
      .lineTo(pinX, dueY + 5)
      .lineTo(pinX - 5, dueY)
      .closePath()
      .fill({ color: pinColor, alpha: anchor.strain ? 0.95 : 0.7 });
    input.world.addChild(pin);
    const cardLeft = cycle.x;
    const cardTop = cycle.y;
    const cardBottom = cycle.y + cycle.height;
    const linkY = Math.min(cardBottom, Math.max(cardTop, dueY));
    const link = new input.pixi.Graphics()
      .moveTo(pinX + 6, dueY)
      .lineTo(cardLeft, linkY)
      .stroke({
        width: 1,
        color: anchor.strain ? input.urgency : input.quiet,
        alpha: anchor.strain ? 0.7 : 0.28,
      });
    input.world.addChild(link);
  }

  const tensions: readonly PlanTensionEdge[] = input.signals.tensions;
  const tensionLayer = new input.pixi.Container();
  const tensionClip = new input.pixi.Graphics()
    .rect(0, input.calendarTop, input.width, input.calendarHeight)
    .fill({ color: 0xffffff });
  tensionLayer.addChild(tensionClip);
  tensionLayer.mask = tensionClip;
  input.world.addChild(tensionLayer);
  for (const tension of tensions) {
    const blocker = input.cycleScreens.get(tension.blockerCycle);
    const blocked = input.cycleScreens.get(tension.blockedCycle);
    if (blocker === undefined || blocked === undefined) continue;
    const sameTrack = blocked.track === blocker.track;
    const blockedToTheLeft = blocked.x <= blocker.x;
    const fromX = sameTrack
      ? blocked.x + blocked.width
      : blockedToTheLeft
        ? blocked.x + blocked.width
        : blocked.x;
    const fromY = blocked.y + blocked.height / 2;
    const toX = sameTrack
      ? blocker.x + blocker.width
      : blockedToTheLeft
        ? blocker.x
        : blocker.x + blocker.width;
    const toY = blocker.y + blocker.height / 2;
    const midX = (fromX + toX) / 2;
    const midY = (fromY + toY) / 2;
    const dx = toX - fromX;
    const dy = toY - fromY;
    const length = Math.hypot(dx, dy);
    if (length < 1) continue;
    const bulgePx = Math.max(36, Math.min(72, length * 0.22));
    const controlX = sameTrack
      ? Math.max(fromX, toX) + 48
      : midX - (dy / length) * bulgePx;
    const controlY = sameTrack ? midY : midY + (dx / length) * bulgePx;
    const curve = new input.pixi.Graphics()
      .moveTo(fromX, fromY)
      .quadraticCurveTo(controlX, controlY, toX, toY)
      .stroke({ width: 2.25, color: input.urgency, alpha: 0.9 });
    tensionLayer.addChild(curve);
  }

  const targets: readonly PlanUbTarget[] = input.signals.unfinished;
  const stacked = new Map<string, number>();
  for (const target of targets) {
    const trackId = target.track;
    const column = trackId === null ? undefined : columnByTrack.get(trackId);
    if (column !== undefined) {
      const inner = Math.max(24, column.width - COLUMN_GAP);
      const visibleLeft = Math.max(column.x, input.padLeft);
      const visibleRight = Math.min(column.x + inner, input.width - 12);
      if (visibleRight - visibleLeft < 56) continue;
    }
    const pxPerMs =
      column === undefined
        ? (input.columns[0]?.scale.pxPerMs ?? 0)
        : column.scale.pxPerMs;
    if (pxPerMs === 0) continue;
    const targetY = instantToY({
      instantMs: target.instantMs,
      viewedInstantMs: input.viewedInstantMs,
      alignY: input.alignY,
      pxPerMs,
    });
    let direction: "up" | "down" | "here" = "here";
    let pinY = targetY;
    if (targetY < input.viewportTop + 10) {
      direction = "up";
      pinY = input.viewportTop + 16;
    } else if (targetY > input.viewportBottom - 10) {
      direction = "down";
      pinY = input.viewportBottom - 16;
    }
    const stackKey = `${trackId ?? "tray"}:${direction}`;
    const stack = stacked.get(stackKey) ?? 0;
    stacked.set(stackKey, stack + 1);
    const basePinX =
      column === undefined
        ? input.width - 22
        : column.x + Math.max(24, column.width - COLUMN_GAP) - 16;
    const unclampedPinX = ubTrackerPinX({
      direction,
      basePinX: direction === "here" ? basePinX - stack * 22 : basePinX,
      nowTick: input.nowTick,
    });
    const pinX =
      column === undefined
        ? unclampedPinX
        : Math.min(
            Math.max(unclampedPinX, Math.max(column.x, input.padLeft) + 16),
            Math.min(
              column.x + Math.max(24, column.width - COLUMN_GAP),
              input.width - 12,
            ) - 16,
          );
    const stackedY =
      direction === "here"
        ? pinY
        : direction === "down"
          ? pinY - stack * 22
          : pinY + stack * 22;
    const mark = new input.pixi.Container();
    mark.eventMode = "static";
    mark.cursor = "pointer";
    const badge = new input.pixi.Graphics()
      .roundRect(pinX - 11, stackedY - 11, 22, 22, 6)
      .fill({ color: input.surface, alpha: 0.94 })
      .stroke({ width: 1.5, color: input.urgency, alpha: 0.95 });
    mark.addChild(badge);
    const glyph = new input.pixi.Text({
      text: direction === "up" ? "↑" : direction === "down" ? "↓" : "◆",
      style: {
        fontFamily: "Nunito, sans-serif",
        fontSize: 12,
        fontWeight: "700",
        fill: input.urgency,
      },
    });
    glyph.x = pinX - 5;
    glyph.y = stackedY - 8;
    mark.addChild(glyph);
    mark.on("pointertap", (event) => {
      event.stopPropagation();
      if (input.didDrag()) return;
      input.onUbActivate(target);
    });
    input.world.addChild(mark);
  }
}

function paintAlignHairline(input: {
  readonly pixi: PixiModule;
  readonly world: Container;
  readonly width: number;
  readonly alignY: number;
  readonly quiet: number;
  readonly padLeft: number;
}): void {
  const hairline = new input.pixi.Graphics();
  const left = input.padLeft;
  const right = Math.max(left + 4, input.width - PAD_X);
  const dash = 5;
  const gap = 6;
  for (let x = left; x < right; x += dash + gap) {
    const end = Math.min(right, x + dash);
    hairline.rect(x, input.alignY, end - x, 1);
  }
  hairline.fill({ color: input.quiet, alpha: 0.22 });
  input.world.addChild(hairline);
}

function paintNowPolyline(input: {
  readonly pixi: PixiModule;
  readonly world: Container;
  readonly polyline: ReturnType<typeof nowPolyline>;
  readonly marigold: number;
  readonly surface: number;
  readonly nowMs: number;
  readonly timeZone: string;
  readonly onNowTick: () => void;
  readonly didDrag: () => boolean;
  readonly textRects: readonly SceneRect[];
  readonly calendarTop: number;
  readonly calendarHeight: number;
  readonly ground: number;
  readonly padLeft: number;
}): void {
  const first = input.polyline.points[0];
  if (first !== undefined) {
    const line = new input.pixi.Graphics();
    let previous = first;
    for (const point of input.polyline.points.slice(1)) {
      strokeNowSegment({
        line,
        from: previous,
        to: point,
        textRects: input.textRects,
      });
      previous = point;
    }
    line.stroke({ width: 2, color: input.marigold, alpha: 0.95 });
    input.world.addChild(line);
  }

  const cover = new input.pixi.Graphics()
    .rect(0, input.calendarTop, input.padLeft, input.calendarHeight)
    .fill({ color: input.ground });
  cover.eventMode = "static";
  input.world.addChild(cover);

  const labelAt = input.polyline.labelAt;
  if (labelAt !== null) {
    const text = formatNowLabel({
      instantMs: input.nowMs,
      timeZone: input.timeZone,
    });
    const label = new input.pixi.Text({
      text,
      style: {
        fontFamily: "Nunito, sans-serif",
        fontSize: 11,
        fontWeight: "700",
        fill: input.marigold,
      },
    });
    const gutterRight = Math.max(12, input.padLeft - 6);
    const pillWidth = Math.min(label.width + 8, Math.max(24, gutterRight - 4));
    const pillX = Math.min(labelAt.x - 3, gutterRight - pillWidth);
    const backing = new input.pixi.Graphics()
      .roundRect(pillX, labelAt.y - 16, pillWidth, 16, 4)
      .fill({ color: input.surface, alpha: 0.88 });
    label.x = pillX + 3;
    label.y = labelAt.y - 15;
    input.world.addChild(backing);
    input.world.addChild(label);
  }

  const tick = input.polyline.edgeTick;
  if (tick === null) return;
  const mark = new input.pixi.Container();
  mark.eventMode = "static";
  mark.cursor = "pointer";
  const hit = new input.pixi.Graphics()
    .roundRect(tick.x - 12, tick.y - 12, 24, 24, 6)
    .fill({ color: input.surface, alpha: 0.92 })
    .stroke({ width: 1.5, color: input.marigold, alpha: 0.9 });
  mark.addChild(hit);
  const glyph = new input.pixi.Text({
    text: tick.direction === "up" ? "↑" : "↓",
    style: {
      fontFamily: "Nunito, sans-serif",
      fontSize: 13,
      fontWeight: "700",
      fill: input.marigold,
    },
  });
  glyph.x = tick.x - 5;
  glyph.y = tick.y - 9;
  mark.addChild(glyph);
  mark.on("pointertap", (event) => {
    event.stopPropagation();
    if (input.didDrag()) return;
    input.onNowTick();
  });
  input.world.addChild(mark);
}

function strokeNowSegment(input: {
  readonly line: InstanceType<PixiModule["Graphics"]>;
  readonly from: { readonly x: number; readonly y: number };
  readonly to: { readonly x: number; readonly y: number };
  readonly textRects: readonly SceneRect[];
}): void {
  if (input.from.y !== input.to.y) {
    input.line.moveTo(input.from.x, input.from.y);
    input.line.lineTo(input.to.x, input.to.y);
    return;
  }
  const left = Math.min(input.from.x, input.to.x);
  const right = Math.max(input.from.x, input.to.x);
  const y = input.from.y;
  const blocked: { start: number; end: number }[] = [];
  for (const rect of input.textRects) {
    if (y < rect.y - 1 || y > rect.y + rect.height + 1) continue;
    const start = Math.max(left, rect.x);
    const end = Math.min(right, rect.x + rect.width);
    if (end > start) blocked.push({ start, end });
  }
  blocked.sort((a, b) => a.start - b.start);
  let cursor = left;
  for (const span of blocked) {
    if (span.start > cursor) {
      input.line.moveTo(cursor, y);
      input.line.lineTo(span.start, y);
    }
    cursor = Math.max(cursor, span.end);
  }
  if (right > cursor) {
    input.line.moveTo(cursor, y);
    input.line.lineTo(right, y);
  }
}

function shiftBelowNow(input: {
  readonly y: number;
  readonly height: number;
  readonly nowY: number;
  readonly bottomLimit: number;
}): number {
  const overlaps =
    input.y < input.nowY + 3 && input.y + input.height > input.nowY - 3;
  if (!overlaps) return input.y;
  const shifted = input.nowY + 6;
  if (shifted + input.height <= input.bottomLimit) return shifted;
  return input.y;
}
