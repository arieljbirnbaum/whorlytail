import {
  defaultCycleAt,
  findCyclePlacement,
  findTrackRow,
  intervalFromMs,
  type MsInterval,
  moveCycleInterval,
  rangeFromDrag,
  resizeCycleInterval,
} from "../domain/cycle-geometry.ts";
import {
  scheduleHasTension,
  scheduleTension,
} from "../domain/schedule-tension.ts";
import type { Intent } from "../intent/bus.ts";
import {
  formatCycleEndEndpoint,
  formatCycleEndpoint,
} from "../ui/cycle-endpoints.ts";
import { goalTitleLabel } from "../ui/labels.ts";
import type { OccupantHit } from "./board-calendar.ts";
import {
  type CalendarOverlay,
  EMPTY_CALENDAR_OVERLAY,
} from "./board-overlay.ts";
import type { BoardPaintInput } from "./board-paint-helpers.ts";
import {
  type CalendarHitLayout,
  cycleEdgeAt,
  cycleHitAt,
  trackSpanAt,
} from "./calendar-hits.ts";
import { yToInstant } from "./projection.ts";

export type PointerSample = {
  readonly x: number;
  readonly y: number;
};

export type BoardGesture =
  | {
      readonly kind: "goal";
      readonly pointerId: number;
      readonly goal: string;
      readonly startX: number;
      readonly startY: number;
      x: number;
      y: number;
      dragging: boolean;
    }
  | {
      readonly kind: "resize";
      readonly pointerId: number;
      readonly cycle: string;
      readonly track: string;
      readonly edge: "start" | "end";
      readonly startX: number;
      readonly startY: number;
      dragging: boolean;
    }
  | {
      readonly kind: "moveCycle";
      readonly pointerId: number;
      readonly cycle: string;
      readonly originTrack: string;
      readonly originStartMs: number;
      readonly grabMs: number;
      readonly startX: number;
      readonly startY: number;
      dragging: boolean;
    }
  | {
      readonly kind: "create";
      readonly pointerId: number;
      readonly track: string;
      readonly originMs: number;
      currentMs: number;
      readonly startX: number;
      readonly startY: number;
      dragging: boolean;
    };

export type CyclePreview = {
  readonly track: string;
  readonly interval: MsInterval;
  readonly constrained: boolean;
};

export function instantOnTrack(input: {
  readonly layout: CalendarHitLayout;
  readonly track: string;
  readonly y: number;
}): number | null {
  const column = input.layout.columns.find((row) => row.track === input.track);
  if (column === undefined) return null;
  return yToInstant({
    y: input.y,
    viewedInstantMs: input.layout.camera.viewedInstantMs,
    alignY: input.layout.alignY,
    pxPerMs: column.scale.pxPerMs,
  });
}

export function beginCalendarGesture(input: {
  readonly layout: CalendarHitLayout;
  readonly paint: BoardPaintInput;
  readonly point: PointerSample;
  readonly pointerId: number;
  readonly shiftKey: boolean;
  readonly occupant: OccupantHit | null;
}): BoardGesture | null {
  if (input.occupant !== null) {
    return {
      kind: "goal",
      pointerId: input.pointerId,
      goal: input.occupant.goal,
      startX: input.point.x,
      startY: input.point.y,
      x: input.point.x,
      y: input.point.y,
      dragging: false,
    };
  }
  const cycle = cycleHitAt(
    input.layout.cycleHits,
    input.point.x,
    input.point.y,
  );
  if (cycle !== null) {
    const edge = cycleEdgeAt(cycle, input.point.y);
    if (edge !== null) {
      return {
        kind: "resize",
        pointerId: input.pointerId,
        cycle: cycle.cycle,
        track: cycle.track,
        edge,
        startX: input.point.x,
        startY: input.point.y,
        dragging: false,
      };
    }
    const placement = findCyclePlacement(input.paint.tracks, cycle.cycle);
    const grabMs = instantOnTrack({
      layout: input.layout,
      track: cycle.track,
      y: input.point.y,
    });
    return {
      kind: "moveCycle",
      pointerId: input.pointerId,
      cycle: cycle.cycle,
      originTrack: cycle.track,
      originStartMs:
        placement === null ? cycle.startMs : placement.interval.startMs,
      grabMs: grabMs === null ? cycle.startMs : grabMs,
      startX: input.point.x,
      startY: input.point.y,
      dragging: false,
    };
  }
  const span = trackSpanAt({
    layout: input.layout,
    x: input.point.x,
    y: input.point.y,
  });
  if (span !== null && input.shiftKey) {
    return {
      kind: "create",
      pointerId: input.pointerId,
      track: span.track,
      originMs: span.instantMs,
      currentMs: span.instantMs,
      startX: input.point.x,
      startY: input.point.y,
      dragging: false,
    };
  }
  return null;
}

export function cyclePreview(input: {
  readonly gesture: Extract<BoardGesture, { kind: "resize" | "moveCycle" }>;
  readonly paint: BoardPaintInput;
  readonly point: PointerSample;
  readonly layout: CalendarHitLayout;
}): CyclePreview | null {
  const gesture = input.gesture;
  const placement = findCyclePlacement(input.paint.tracks, gesture.cycle);
  if (placement === null) return null;
  if (gesture.kind === "resize") {
    const column = input.layout.columns.find(
      (row) => row.track === gesture.track,
    );
    const row = findTrackRow(input.layout.tracks, gesture.track);
    const instantMs = instantOnTrack({
      layout: input.layout,
      track: gesture.track,
      y: input.point.y,
    });
    if (column === undefined || row === null || instantMs === null) return null;
    const resized = resizeCycleInterval({
      interval: placement.interval,
      edge: gesture.edge,
      instantMs,
      rhythmMs: column.scale.rhythmMs,
      timeZone: input.paint.timeZone,
      track: row,
      cycle: gesture.cycle,
    });
    if (resized === null) {
      return {
        track: gesture.track,
        interval: placement.interval,
        constrained: true,
      };
    }
    return {
      track: gesture.track,
      interval: resized.interval,
      constrained: resized.constrained,
    };
  }
  const span = trackSpanAt({
    layout: input.layout,
    x: input.point.x,
    y: input.point.y,
  });
  const targetTrack = span === null ? gesture.originTrack : span.track;
  const column = input.layout.columns.find((row) => row.track === targetTrack);
  const row = findTrackRow(input.layout.tracks, targetTrack);
  const grabMs = instantOnTrack({
    layout: input.layout,
    track: targetTrack,
    y: input.point.y,
  });
  if (column === undefined || row === null || grabMs === null) return null;
  const moved = moveCycleInterval({
    interval: placement.interval,
    deltaMs: grabMs - gesture.grabMs,
    rhythmMs: column.scale.rhythmMs,
    timeZone: input.paint.timeZone,
    track: row,
    cycle: gesture.cycle,
  });
  if (moved === null) {
    return {
      track: targetTrack,
      interval: placement.interval,
      constrained: true,
    };
  }
  return {
    track: targetTrack,
    interval: moved.interval,
    constrained: moved.constrained,
  };
}

export function createPreview(input: {
  readonly gesture: Extract<BoardGesture, { kind: "create" }>;
  readonly paint: BoardPaintInput;
  readonly layout: CalendarHitLayout;
}): { readonly interval: MsInterval; readonly constrained: boolean } | null {
  const column = input.layout.columns.find(
    (row) => row.track === input.gesture.track,
  );
  const row = findTrackRow(input.layout.tracks, input.gesture.track);
  if (column === undefined || row === null) return null;
  const interval = rangeFromDrag({
    originMs: input.gesture.originMs,
    currentMs: input.gesture.currentMs,
    rhythmMs: column.scale.rhythmMs,
    timeZone: input.paint.timeZone,
    track: row,
  });
  if (interval === null) {
    return {
      interval: {
        startMs: Math.min(input.gesture.originMs, input.gesture.currentMs),
        endMs: Math.max(input.gesture.originMs, input.gesture.currentMs),
      },
      constrained: true,
    };
  }
  return { interval, constrained: false };
}

export function overlayForGesture(input: {
  readonly gesture: BoardGesture;
  readonly paint: BoardPaintInput;
  readonly point: PointerSample;
  readonly layout: CalendarHitLayout | null;
  readonly trayTop: number;
  readonly trayHeight: number;
}): CalendarOverlay {
  if (input.gesture.kind === "goal") {
    const overTray =
      input.trayHeight > 0 &&
      input.point.y >= input.trayTop &&
      input.point.y <= input.trayTop + input.trayHeight;
    const hit =
      input.layout === null
        ? null
        : cycleHitAt(input.layout.cycleHits, input.point.x, input.point.y);
    const record = input.paint.goals.get(input.gesture.goal);
    const title =
      record === undefined ? goalTitleLabel("") : goalTitleLabel(record.title);
    let tension = false;
    if (hit !== null) {
      tension = scheduleHasTension(
        scheduleTension({
          goal: input.gesture.goal,
          cycle: hit.cycle,
          tracks: input.paint.tracks,
          schedule: input.paint.schedule,
          dues: input.paint.dues,
          blocks: input.paint.blocks,
        }),
      );
    }
    return {
      highlightCycle: hit === null ? null : hit.cycle,
      tension,
      trayDrop: overTray,
      preview: null,
      tooltip: null,
      ghost: { title, x: input.point.x, y: input.point.y },
      insertionTitle: hit === null ? null : title,
    };
  }
  if (input.layout === null) return EMPTY_CALENDAR_OVERLAY;
  if (input.gesture.kind === "resize" || input.gesture.kind === "moveCycle") {
    const preview = cyclePreview({
      gesture: input.gesture,
      paint: input.paint,
      point: input.point,
      layout: input.layout,
    });
    if (preview === null) return EMPTY_CALENDAR_OVERLAY;
    const tooltipText =
      input.gesture.kind === "moveCycle"
        ? `${formatCycleEndpoint(preview.interval.startMs, input.paint.timeZone)} → ${formatCycleEndEndpoint(preview.interval.endMs, input.paint.timeZone)}`
        : input.gesture.edge === "end"
          ? formatCycleEndEndpoint(preview.interval.endMs, input.paint.timeZone)
          : formatCycleEndpoint(preview.interval.startMs, input.paint.timeZone);
    return {
      highlightCycle: null,
      tension: preview.constrained,
      trayDrop: false,
      preview: {
        track: preview.track,
        startMs: preview.interval.startMs,
        endMs: preview.interval.endMs,
        constrained: preview.constrained,
      },
      tooltip: { x: input.point.x, y: input.point.y, text: tooltipText },
      ghost: null,
      insertionTitle: null,
    };
  }
  const preview = createPreview({
    gesture: input.gesture,
    paint: input.paint,
    layout: input.layout,
  });
  if (preview === null) return EMPTY_CALENDAR_OVERLAY;
  return {
    highlightCycle: null,
    tension: preview.constrained,
    trayDrop: false,
    preview: {
      track: input.gesture.track,
      startMs: preview.interval.startMs,
      endMs: preview.interval.endMs,
      constrained: preview.constrained,
    },
    tooltip: {
      x: input.point.x,
      y: input.point.y,
      text: `${formatCycleEndpoint(preview.interval.startMs, input.paint.timeZone)} → ${formatCycleEndEndpoint(preview.interval.endMs, input.paint.timeZone)}`,
    },
    ghost: null,
    insertionTitle: null,
  };
}

export function dropGoalIntent(input: {
  readonly goal: string;
  readonly point: PointerSample;
  readonly paint: BoardPaintInput;
  readonly layout: CalendarHitLayout | null;
  readonly trayTop: number;
  readonly trayHeight: number;
}): Intent | null {
  const overTray =
    input.trayHeight > 0 &&
    input.point.y >= input.trayTop &&
    input.point.y <= input.trayTop + input.trayHeight;
  if (overTray) {
    const scheduled = input.paint.schedule.some(
      (row) => row.goal === input.goal,
    );
    if (!scheduled) return null;
    return { kind: "unscheduleGoal", goal: input.goal };
  }
  if (input.layout === null) return null;
  const hit = cycleHitAt(input.layout.cycleHits, input.point.x, input.point.y);
  if (hit === null) return null;
  return { kind: "scheduleGoal", goal: input.goal, cycle: hit.cycle };
}

export function defaultCycleCommit(input: {
  readonly track: string;
  readonly instantMs: number;
  readonly paint: BoardPaintInput;
  readonly layout: CalendarHitLayout;
}):
  | { readonly kind: "create"; readonly intent: Intent }
  | {
      readonly kind: "constrained";
      readonly overlay: CalendarOverlay;
    }
  | { readonly kind: "skip" } {
  const column = input.layout.columns.find((row) => row.track === input.track);
  const row = findTrackRow(input.layout.tracks, input.track);
  if (column === undefined || row === null) return { kind: "skip" };
  const intervalMs = defaultCycleAt({
    instantMs: input.instantMs,
    rhythmMs: column.scale.rhythmMs,
    timeZone: input.paint.timeZone,
    track: row,
  });
  if (intervalMs === null) {
    return {
      kind: "constrained",
      overlay: {
        ...EMPTY_CALENDAR_OVERLAY,
        preview: {
          track: input.track,
          startMs: input.instantMs,
          endMs: input.instantMs + column.scale.rhythmMs,
          constrained: true,
        },
      },
    };
  }
  const interval = intervalFromMs(
    intervalMs.startMs,
    intervalMs.endMs,
    input.paint.timeZone,
  );
  if (interval === null) return { kind: "skip" };
  return {
    kind: "create",
    intent: { kind: "createCycle", track: input.track, interval },
  };
}

export function placeCycleIntent(input: {
  readonly cycle: string;
  readonly preview: CyclePreview;
  readonly timeZone: string;
}): Intent | null {
  if (input.preview.constrained) return null;
  const interval = intervalFromMs(
    input.preview.interval.startMs,
    input.preview.interval.endMs,
    input.timeZone,
  );
  if (interval === null) return null;
  return {
    kind: "placeCycle",
    cycle: input.cycle,
    track: input.preview.track,
    interval,
  };
}

export function createCycleIntent(input: {
  readonly track: string;
  readonly preview: {
    readonly interval: MsInterval;
    readonly constrained: boolean;
  };
  readonly timeZone: string;
}): Intent | null {
  if (input.preview.constrained) return null;
  const interval = intervalFromMs(
    input.preview.interval.startMs,
    input.preview.interval.endMs,
    input.timeZone,
  );
  if (interval === null) return null;
  return { kind: "createCycle", track: input.track, interval };
}
