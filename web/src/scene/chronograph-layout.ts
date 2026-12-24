import { MS_PER_DAY, MS_PER_HOUR, rhythmKind } from "../domain/datetime.ts";
import type { GoalRecord } from "../domain/goals.ts";
import { isFinished } from "../domain/goals.ts";
import type { SchedulePlacement } from "../domain/schedule.ts";
import type { WireCycleRow, WireTrackRow } from "../domain/tracks.ts";
import {
  cycleSpanLabel,
  formatShortInstant,
  remainingTimeLabel,
} from "../ui/labels.ts";
import {
  cycleBoundsMs,
  trackRhythmMs,
  tracksForCalendar,
} from "./projection.ts";

export const CHRONOGRAPH_MIN_WIDTH_PX = 64;
export const CHRONOGRAPH_MAX_WIDTH_PX = 156;
export const CHRONOGRAPH_TAPER = 0.74;
export const CHRONOGRAPH_PEEK_GAIN_PX = 92;
export const CHRONOGRAPH_CANVAS_PX = 720;
export const CHRONOGRAPH_VESSEL_MIN_PX = 88;
export const CHRONOGRAPH_MOBILE_INNER_PX = 72;
export const CHRONOGRAPH_MOBILE_OUTER_PX = 48;
export const CHRONOGRAPH_MOBILE_DRAWER_PX = 248;

export type ChronographCyclePhase = "past" | "present" | "future";

export type ChronographCycleView = {
  readonly cycle: string;
  readonly title: string;
  readonly when: string;
  readonly remaining: string;
  readonly phase: ChronographCyclePhase;
  readonly unfinished: boolean;
  readonly topPx: number;
  readonly heightPx: number;
  readonly fluidTopPx: number;
  readonly fluidHeightPx: number;
  readonly fillPercent: number;
};

export type ChronographTrackView = {
  readonly track: string;
  readonly label: string;
  readonly widthPx: number;
  readonly cycles: readonly ChronographCycleView[];
};

export type ChronographLayout = {
  readonly tracks: readonly ChronographTrackView[];
  readonly nowTopPx: number;
  readonly canvasPx: number;
  readonly empty: boolean;
};

export function chronographPeekFromDelta(deltaPx: number): number {
  return chronographPeekFromDrag({ startPeek: 0, deltaPx });
}

export function chronographPeekFromDrag(input: {
  readonly startPeek: number;
  readonly deltaPx: number;
}): number {
  const next = input.startPeek + input.deltaPx / 180;
  if (next < 0) return 0;
  if (next > 1) return 1;
  return next;
}

export function chronographTrackWidth(input: {
  readonly index: number;
  readonly total: number;
  readonly peek: number;
  readonly mobile: boolean;
  readonly pulled: boolean;
}): number {
  if (input.mobile && !input.pulled) {
    if (input.index === input.total - 1) return CHRONOGRAPH_MOBILE_INNER_PX;
    return CHRONOGRAPH_MOBILE_OUTER_PX;
  }
  const fromRight = input.total - 1 - input.index;
  const resting = Math.max(
    CHRONOGRAPH_MIN_WIDTH_PX,
    CHRONOGRAPH_MAX_WIDTH_PX * CHRONOGRAPH_TAPER ** fromRight,
  );
  const peeked =
    resting + input.peek * (fromRight + 1) * CHRONOGRAPH_PEEK_GAIN_PX;
  return Math.round(peeked);
}

export function layoutChronograph(input: {
  readonly tracks: readonly WireTrackRow[];
  readonly schedule: readonly SchedulePlacement[];
  readonly goals: ReadonlyMap<string, GoalRecord>;
  readonly nowMs: number;
  readonly timeZone: string;
  readonly peek: number;
  readonly mobile: boolean;
  readonly pulled: boolean;
}): ChronographLayout {
  const ordered = tracksForCalendar(input.tracks);
  const visible = input.mobile && !input.pulled ? ordered.slice(-2) : ordered;
  const window = chronographWindow({
    tracks: ordered,
    nowMs: input.nowMs,
  });
  const canvasPx = CHRONOGRAPH_CANVAS_PX;
  const nowTopPx = timeToPx({
    instantMs: input.nowMs,
    windowStartMs: window.startMs,
    windowEndMs: window.endMs,
    canvasPx,
  });

  const tracks: ChronographTrackView[] = [];
  for (const [index, track] of visible.entries()) {
    const sourceIndex = input.tracks.findIndex(
      (row) => row.track === track.track,
    );
    const rhythmMs = trackRhythmMs(
      track,
      sourceIndex < 0 ? index : sourceIndex,
    );
    const cycles: ChronographCycleView[] = [];
    for (const cycle of track.cycles) {
      const view = chronographCycleView({
        cycle,
        schedule: input.schedule,
        goals: input.goals,
        nowMs: input.nowMs,
        timeZone: input.timeZone,
        windowStartMs: window.startMs,
        windowEndMs: window.endMs,
        canvasPx,
        nowTopPx,
      });
      if (view !== null) cycles.push(view);
    }
    tracks.push({
      track: track.track,
      label: chronographCadenceLabel(rhythmMs),
      widthPx: chronographTrackWidth({
        index,
        total: visible.length,
        peek: input.peek,
        mobile: input.mobile,
        pulled: input.pulled,
      }),
      cycles,
    });
  }

  const fitted =
    input.mobile && input.pulled
      ? fitMobileDrawerTracks(tracks, CHRONOGRAPH_MOBILE_DRAWER_PX)
      : tracks;

  return {
    tracks: fitted,
    nowTopPx,
    canvasPx,
    empty: fitted.every((track) => track.cycles.length === 0),
  };
}

function fitMobileDrawerTracks(
  tracks: readonly ChronographTrackView[],
  budgetPx: number,
): ChronographTrackView[] {
  let total = 0;
  for (const track of tracks) total += track.widthPx;
  if (total <= budgetPx || total === 0) return [...tracks];
  const fitted = tracks.map((track) => ({
    ...track,
    widthPx: Math.max(1, Math.floor((track.widthPx * budgetPx) / total)),
  }));
  let used = 0;
  for (const track of fitted) used += track.widthPx;
  const innermost = fitted[fitted.length - 1];
  if (innermost !== undefined) innermost.widthPx += budgetPx - used;
  return fitted;
}

function chronographWindow(input: {
  readonly tracks: readonly WireTrackRow[];
  readonly nowMs: number;
}): { readonly startMs: number; readonly endMs: number } {
  const innermost = input.tracks[input.tracks.length - 1];
  const rhythmMs =
    innermost === undefined
      ? MS_PER_DAY
      : trackRhythmMs(innermost, input.tracks.length - 1);
  const span = Math.max(rhythmMs * 4, 12 * MS_PER_HOUR);
  return {
    startMs: input.nowMs - span * 0.45,
    endMs: input.nowMs + span * 0.55,
  };
}

function chronographCycleView(input: {
  readonly cycle: WireCycleRow;
  readonly schedule: readonly SchedulePlacement[];
  readonly goals: ReadonlyMap<string, GoalRecord>;
  readonly nowMs: number;
  readonly timeZone: string;
  readonly windowStartMs: number;
  readonly windowEndMs: number;
  readonly canvasPx: number;
  readonly nowTopPx: number;
}): ChronographCycleView | null {
  const bounds = cycleBoundsMs(input.cycle);
  if (bounds === null) return null;
  const topPx = timeToPx({
    instantMs: bounds.startMs,
    windowStartMs: input.windowStartMs,
    windowEndMs: input.windowEndMs,
    canvasPx: input.canvasPx,
  });
  const endPx = timeToPx({
    instantMs: bounds.endMs,
    windowStartMs: input.windowStartMs,
    windowEndMs: input.windowEndMs,
    canvasPx: input.canvasPx,
  });
  const heightPx = Math.max(CHRONOGRAPH_VESSEL_MIN_PX, endPx - topPx);
  const phase = cyclePhase(bounds.startMs, bounds.endMs, input.nowMs);
  const unfinished = cycleUnfinished({
    cycle: input.cycle.cycle,
    endMs: bounds.endMs,
    nowMs: input.nowMs,
    schedule: input.schedule,
    goals: input.goals,
  });
  const fluid = fluidGeometry({
    phase,
    topPx,
    heightPx,
    nowTopPx: input.nowTopPx,
  });
  return {
    cycle: input.cycle.cycle,
    title: cycleSpanLabel({
      startMs: bounds.startMs,
      endMs: bounds.endMs,
      timeZone: input.timeZone,
    }),
    when: `${formatShortInstant(bounds.startMs, input.timeZone)} → ${formatShortInstant(bounds.endMs, input.timeZone)}`,
    remaining:
      phase === "present"
        ? remainingTimeLabel({ endMs: bounds.endMs, nowMs: input.nowMs })
        : "",
    phase,
    unfinished,
    topPx,
    heightPx,
    fluidTopPx: fluid.topPx,
    fluidHeightPx: fluid.heightPx,
    fillPercent: heightPx === 0 ? 0 : (fluid.heightPx / heightPx) * 100,
  };
}

function cyclePhase(
  startMs: number,
  endMs: number,
  nowMs: number,
): ChronographCyclePhase {
  if (endMs <= nowMs) return "past";
  if (startMs > nowMs) return "future";
  return "present";
}

function cycleUnfinished(input: {
  readonly cycle: string;
  readonly endMs: number;
  readonly nowMs: number;
  readonly schedule: readonly SchedulePlacement[];
  readonly goals: ReadonlyMap<string, GoalRecord>;
}): boolean {
  if (input.endMs > input.nowMs) return false;
  for (const row of input.schedule) {
    if (row.cycle !== input.cycle) continue;
    const goal = input.goals.get(row.goal);
    if (goal === undefined) continue;
    if (!isFinished(goal.state)) return true;
  }
  return false;
}

function fluidGeometry(input: {
  readonly phase: ChronographCyclePhase;
  readonly topPx: number;
  readonly heightPx: number;
  readonly nowTopPx: number;
}): { readonly topPx: number; readonly heightPx: number } {
  if (input.phase !== "present") {
    return { topPx: input.heightPx, heightPx: 0 };
  }
  const meniscus = input.nowTopPx - input.topPx;
  const topPx = Math.max(0, Math.min(input.heightPx, meniscus));
  return {
    topPx,
    heightPx: Math.max(0, input.heightPx - topPx),
  };
}

function timeToPx(input: {
  readonly instantMs: number;
  readonly windowStartMs: number;
  readonly windowEndMs: number;
  readonly canvasPx: number;
}): number {
  const span = input.windowEndMs - input.windowStartMs;
  if (span <= 0) return 0;
  return ((input.instantMs - input.windowStartMs) / span) * input.canvasPx;
}

export function chronographCadenceLabel(rhythmMs: number): string {
  if (rhythmMs >= 300 * MS_PER_DAY) return "Year";
  if (rhythmMs >= 80 * MS_PER_DAY) return "Quarter";
  if (rhythmMs >= 20 * MS_PER_DAY) return "Month";
  const kind = rhythmKind(rhythmMs);
  if (kind === "week") return "Week";
  if (kind === "day") return "Day";
  return "Hour";
}
