import type { IntentBus } from "../intent/bus.ts";
import { cycleSpanLabel, trackLabel } from "../ui/labels.ts";
import {
  type BoardPaintInput,
  COLUMN_GAP,
  fitLine,
  occupantsInCycle,
  PAD_X,
  PAD_Y,
  planTintAt,
} from "./board-paint-helpers.ts";
import {
  type CalendarCamera,
  clampTrackOriginX,
  cycleBoundsMs,
  instantToY,
  layoutTrackColumns,
  RHYTHM_HEIGHT_PX,
  rhythmLabels,
  scalesForTracks,
  TRACK_MIN_WIDTH_PX,
} from "./projection.ts";

type PixiModule = typeof import("pixi.js");
type Container = InstanceType<PixiModule["Container"]>;

export type CalendarPaintState = {
  camera: CalendarCamera;
};

export function paintCalendarLayer(input: {
  readonly state: CalendarPaintState;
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
}): void {
  const {
    state,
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

  state.camera = {
    viewedInstantMs: state.camera.viewedInstantMs,
    trackOriginX: clampTrackOriginX({
      trackOriginX: state.camera.trackOriginX,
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
    trackOriginX: state.camera.trackOriginX,
  });
  const alignY = calendarTop + calendarHeight / 2;
  const viewedInstantMs = state.camera.viewedInstantMs;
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
          bus.publish({ kind: "openCycleReview", cycle: cycleId });
          return;
        }
        bus.publish({ kind: "inspectCycle", cycle: cycleId });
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
          bus.publish({ kind: "selectGoal", goal: goalId });
          bus.publish({ kind: "openGoalEdit", goal: goalId });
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
