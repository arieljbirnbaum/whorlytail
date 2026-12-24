import {
  type BoardPaintInput,
  fitLine,
  type PixiContainer,
  type PixiModule,
  planTintForTrack,
} from "./board-paint-helpers.ts";
import {
  CHRONOMETER_FOOTER_PX,
  CHRONOMETER_HEADER_PX,
  type ChronometerStripLayout,
  type ChronometerTrackLayout,
  horizontalBarMetrics,
  layoutChronometer,
} from "./chronometer-layout.ts";

type Container = PixiContainer;

export function paintChronometerLayer(input: {
  readonly pixi: PixiModule;
  readonly world: Container;
  readonly paint: BoardPaintInput;
  readonly width: number;
  readonly height: number;
  readonly ink: number;
  readonly marigold: number;
  readonly quiet: number;
  readonly surface: number;
}): void {
  const { pixi, world, paint, width, height, ink, marigold, quiet, surface } =
    input;
  const layout = layoutChronometer({
    tracks: paint.tracks,
    nowMs: paint.nowMs,
    timeZone: paint.timeZone,
    width,
    height,
  });
  if (layout.tracks.length === 0) {
    const label = new pixi.Text({
      text: "No tracks yet",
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
  if (layout.orientation === "horizontal") {
    paintHorizontal({
      pixi,
      world,
      layout,
      width,
      ink,
      marigold,
      quiet,
      surface,
      planId: paint.planId,
      planAccent: paint.planAccent,
    });
    return;
  }
  paintVertical({
    pixi,
    world,
    layout,
    height,
    ink,
    marigold,
    quiet,
    surface,
    planId: paint.planId,
    planAccent: paint.planAccent,
  });
}

function paintVertical(input: {
  readonly pixi: PixiModule;
  readonly world: Container;
  readonly layout: ChronometerStripLayout;
  readonly height: number;
  readonly ink: number;
  readonly marigold: number;
  readonly quiet: number;
  readonly surface: number;
  readonly planId: string;
  readonly planAccent: BoardPaintInput["planAccent"];
}): void {
  const {
    pixi,
    world,
    layout,
    height,
    ink,
    marigold,
    quiet,
    surface,
    planId,
    planAccent,
  } = input;
  const caption = new pixi.Text({
    text: "Coarser → finer",
    style: {
      fontFamily: "Nunito, sans-serif",
      fontSize: 10,
      fontWeight: "700",
      fill: quiet,
    },
  });
  caption.x = 8;
  caption.y = 4;
  world.addChild(caption);
  for (const [index, track] of layout.tracks.entries()) {
    paintVerticalTrack({
      pixi,
      world,
      track,
      height,
      ink,
      marigold,
      quiet,
      surface,
      planId,
      planAccent,
      trackIndex: index,
    });
  }
  paintNowPolyline({
    pixi,
    world,
    layout,
    marigold,
    quiet,
  });
}

function paintVerticalTrack(input: {
  readonly pixi: PixiModule;
  readonly world: Container;
  readonly track: ChronometerTrackLayout;
  readonly height: number;
  readonly ink: number;
  readonly marigold: number;
  readonly quiet: number;
  readonly surface: number;
  readonly planId: string;
  readonly planAccent: BoardPaintInput["planAccent"];
  readonly trackIndex: number;
}): void {
  const {
    pixi,
    world,
    track,
    height,
    ink,
    marigold,
    quiet,
    surface,
    planId,
    planAccent,
    trackIndex,
  } = input;
  const tint = planTintForTrack(planId, trackIndex, planAccent);
  const heading = new pixi.Text({
    text: fitLine(track.heading, track.width),
    style: {
      fontFamily: "Nunito, sans-serif",
      fontSize: 10,
      fontWeight: "700",
      fill: ink,
    },
  });
  heading.x = track.x;
  heading.y = 18;
  world.addChild(heading);
  if (track.remaining !== null) {
    const remaining = new pixi.Text({
      text: track.remaining,
      style: {
        fontFamily: "Nunito, sans-serif",
        fontSize: 10,
        fontWeight: "700",
        fill: marigold,
      },
    });
    remaining.x = track.x;
    remaining.y = 32;
    world.addChild(remaining);
  }

  const bodyTop = CHRONOMETER_HEADER_PX;
  const bodyBottom = Math.max(bodyTop + 24, height - CHRONOMETER_FOOTER_PX);
  const well = new pixi.Graphics()
    .roundRect(
      track.x,
      bodyTop,
      track.width,
      Math.max(24, bodyBottom - bodyTop),
      5,
    )
    .fill({ color: tint, alpha: 0.1 });
  world.addChild(well);

  for (const cycle of track.cycles) {
    const ended = cycle.phase === "past";
    const current = cycle.phase === "present";
    const cell = new pixi.Graphics()
      .roundRect(
        track.x + 2,
        cycle.top,
        Math.max(8, track.width - 4),
        cycle.height,
        4,
      )
      .fill({
        color: current ? marigold : surface,
        alpha: ended ? 0.35 : current ? 0.28 : 0.7,
      })
      .stroke({
        width: current ? 1.6 : 1,
        color: current ? marigold : ended ? quiet : ink,
        alpha: ended ? 0.35 : current ? 0.9 : 0.28,
      });
    world.addChild(cell);
    if (
      cycle.height >= 16 &&
      track.width >= 28 &&
      cycle.label !== track.heading
    ) {
      const cycleLabel = new pixi.Text({
        text: fitLine(cycle.label, track.width - 8),
        style: {
          fontFamily: "Nunito, sans-serif",
          fontSize: 9,
          fill: ended ? quiet : ink,
        },
      });
      cycleLabel.x = track.x + 4;
      cycleLabel.y = cycle.top + 3;
      world.addChild(cycleLabel);
    }
  }
}

function paintNowPolyline(input: {
  readonly pixi: PixiModule;
  readonly world: Container;
  readonly layout: ChronometerStripLayout;
  readonly marigold: number;
  readonly quiet: number;
}): void {
  const points = input.layout.polyline;
  const first = points[0];
  if (first === undefined) return;
  const line = new input.pixi.Graphics();
  line.moveTo(first.x, first.y);
  for (const point of points.slice(1)) {
    line.lineTo(point.x, point.y);
  }
  line.stroke({ width: 2, color: input.marigold, alpha: 0.95 });
  input.world.addChild(line);

  const anchor = input.layout.nowAnchor;
  if (anchor === null) return;
  const pill = new input.pixi.Graphics()
    .roundRect(2, Math.max(2, anchor.y - 13), 26, 12, 3)
    .fill({ color: input.marigold, alpha: 0.18 });
  input.world.addChild(pill);
  const label = new input.pixi.Text({
    text: "Now",
    style: {
      fontFamily: "Nunito, sans-serif",
      fontSize: 9,
      fontWeight: "700",
      fill: input.quiet,
    },
  });
  label.x = 5;
  label.y = Math.max(3, anchor.y - 12);
  input.world.addChild(label);
}

function paintHorizontal(input: {
  readonly pixi: PixiModule;
  readonly world: Container;
  readonly layout: ChronometerStripLayout;
  readonly width: number;
  readonly ink: number;
  readonly marigold: number;
  readonly quiet: number;
  readonly surface: number;
  readonly planId: string;
  readonly planAccent: BoardPaintInput["planAccent"];
}): void {
  const {
    pixi,
    world,
    layout,
    width,
    ink,
    marigold,
    quiet,
    surface,
    planId,
    planAccent,
  } = input;
  const caption = new pixi.Text({
    text: "Coarser → finer",
    style: {
      fontFamily: "Nunito, sans-serif",
      fontSize: 10,
      fontWeight: "700",
      fill: quiet,
    },
  });
  caption.x = 8;
  caption.y = 3;
  world.addChild(caption);

  const metrics = horizontalBarMetrics({ width });
  for (const [index, track] of layout.tracks.entries()) {
    const tint = planTintForTrack(planId, index, planAccent);
    const heading = new pixi.Text({
      text: fitLine(track.heading, metrics.barLeft - 12),
      style: {
        fontFamily: "Nunito, sans-serif",
        fontSize: 10,
        fontWeight: "700",
        fill: ink,
      },
    });
    heading.x = 8;
    heading.y = track.nowY - 7;
    world.addChild(heading);

    const cycle = track.cycles[0];
    const barTop = cycle === undefined ? track.nowY - 7 : cycle.top;
    const barHeight = cycle === undefined ? 14 : cycle.height;
    const frame = new pixi.Graphics()
      .roundRect(metrics.barLeft, barTop, metrics.barWidth, barHeight, 4)
      .fill({ color: surface, alpha: 0.95 })
      .stroke({ width: 1, color: tint, alpha: 0.45 });
    world.addChild(frame);

    if (cycle !== undefined) {
      const fillWidth = Math.max(2, metrics.barWidth * cycle.elapsedFraction);
      const fill = new pixi.Graphics()
        .roundRect(metrics.barLeft, barTop, fillWidth, barHeight, 4)
        .fill({ color: marigold, alpha: 0.8 });
      world.addChild(fill);
      const nowX = metrics.barLeft + metrics.barWidth * cycle.elapsedFraction;
      const nowMark = new pixi.Graphics()
        .rect(nowX - 1, barTop, 2, barHeight)
        .fill({ color: marigold });
      world.addChild(nowMark);
    }

    if (track.remaining !== null) {
      const remaining = new pixi.Text({
        text: track.remaining,
        style: {
          fontFamily: "Nunito, sans-serif",
          fontSize: 10,
          fontWeight: "700",
          fill: marigold,
        },
      });
      remaining.x = metrics.remainingLeft;
      remaining.y = track.nowY - 7;
      world.addChild(remaining);
    }
  }
}
