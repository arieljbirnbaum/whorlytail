import type {
  GoalView as DesignGoal,
  GoalState as DesignGoalState,
} from "../design/model.ts";
import {
  type Cadence,
  type CadenceTick,
  type CalendarTrack,
  type CycleView,
  NOW_MIN,
} from "../design/model.ts";
import { planAccentId, planAccentOverride } from "../design/plan-accent.ts";
import type { PlanAccentId } from "../design/tokens.ts";
import { cycleIntervalMs } from "../domain/cycle-geometry.ts";
import {
  addLocalDaysMs,
  floorLocalHoursMs,
  isoWeekNumber,
  localPartsInZone,
  MS_PER_DAY,
  MS_PER_HOUR,
  resolveLocalStamp,
  startOfLocalDayMs,
  startOfLocalIsoWeekMs,
} from "../domain/datetime.ts";
import type { DependencyEdge } from "../domain/dependencies.ts";
import type { GoalRecord, GoalState } from "../domain/goals.ts";
import { isFinished } from "../domain/goals.ts";
import type { ParentLink } from "../domain/parents.ts";
import type { PlanRecord } from "../domain/plans.ts";
import type { CycleReviewRow, GoalOutcomeRow } from "../domain/review.ts";
import type { DueRow, SchedulePlacement } from "../domain/schedule.ts";
import type { WireTrackRow } from "../domain/tracks.ts";
import type { PlanVisibility } from "../persist/plan-visibility.ts";
import {
  chronometerTrackLabel,
  cycleSpanLabel,
  formatTrackScaleLabel,
  remainingTimeLabel,
} from "./labels.ts";

const MS_PER_MINUTE = 60 * 1000;
const MS_PER_WEEK = 7 * MS_PER_DAY;

export type CalendarBoard = {
  readonly plan: PlanRecord;
  readonly goals: ReadonlyMap<string, GoalRecord>;
  readonly tracks: readonly WireTrackRow[];
  readonly schedule: readonly SchedulePlacement[];
  readonly parents: readonly ParentLink[];
  readonly blocks: readonly DependencyEdge[];
  readonly dues: readonly DueRow[];
  readonly cycleReviews: readonly CycleReviewRow[];
  readonly goalOutcomes: readonly GoalOutcomeRow[];
};

export function designGoalState(
  state: GoalState,
  unfinished: boolean,
): DesignGoalState {
  if (unfinished && !isFinished(state)) return "unfinished";
  if (state === "needsAction") return "todo";
  if (state === "inProgress") return "active";
  if (state === "completed") return "done";
  return "dropped";
}

export function cadenceFromRhythm(rhythmMs: number): Cadence {
  if (rhythmMs >= 300 * MS_PER_DAY) return "year";
  if (rhythmMs >= 20 * MS_PER_DAY) return "month";
  if (rhythmMs >= 5 * MS_PER_DAY) return "week";
  if (rhythmMs >= MS_PER_DAY) return "day";
  return "hour";
}

export function trackRhythmMs(track: WireTrackRow, trackIndex: number): number {
  const durations: number[] = [];
  for (const cycle of track.cycles) {
    const bounds = cycleIntervalMs(cycle.interval);
    if (bounds === null) continue;
    const span = bounds.endMs - bounds.startMs;
    if (span > 0) durations.push(span);
  }
  if (durations.length > 0) return medianPositive(durations);
  if (trackIndex <= 0) return MS_PER_WEEK;
  if (trackIndex === 1) return MS_PER_DAY;
  return MS_PER_HOUR * 6;
}

export function minutesFromNow(nowMs: number, instantMs: number): number {
  return NOW_MIN + (instantMs - nowMs) / MS_PER_MINUTE;
}

export function liveTicks(input: {
  readonly cadence: Cadence;
  readonly nowMs: number;
  readonly timeZone: string;
}): CadenceTick[] {
  const ticks: CadenceTick[] = [];
  if (input.cadence === "hour") {
    for (let hour = -2; hour <= 2; hour += 1) {
      const instant = input.nowMs + hour * MS_PER_HOUR;
      const parts = localPartsInZone(instant, input.timeZone);
      if (parts === null) continue;
      ticks.push({
        label: `${pad(parts.hour)}:00`,
        atMin: minutesFromNow(input.nowMs, hourStart(instant, input.timeZone)),
        major: parts.hour % 3 === 0,
      });
    }
    return ticks;
  }
  if (input.cadence === "day") {
    for (let day = -1; day <= 2; day += 1) {
      const instant = input.nowMs + day * MS_PER_DAY;
      const parts = localPartsInZone(instant, input.timeZone);
      if (parts === null) continue;
      ticks.push({
        label: `${weekday(instant, input.timeZone)} ${String(parts.day)}`,
        atMin: minutesFromNow(input.nowMs, dayStart(instant, input.timeZone)),
        major: true,
      });
    }
    return ticks;
  }
  if (input.cadence === "week" || input.cadence === "sprint") {
    for (let week = -2; week <= 2; week += 1) {
      const instant = input.nowMs + week * MS_PER_WEEK;
      ticks.push({
        label: weekLabel(instant, input.timeZone),
        atMin: minutesFromNow(input.nowMs, weekStart(instant, input.timeZone)),
        major: true,
      });
    }
    return ticks;
  }
  if (input.cadence === "month") {
    for (let month = -2; month <= 2; month += 1) {
      const instant = addMonths(input.nowMs, month, input.timeZone);
      const parts = localPartsInZone(instant, input.timeZone);
      if (parts === null) continue;
      ticks.push({
        label: monthLabel(parts.month),
        atMin: minutesFromNow(input.nowMs, monthStart(instant, input.timeZone)),
        major: true,
      });
    }
    return ticks;
  }
  const parts = localPartsInZone(input.nowMs, input.timeZone);
  if (parts === null) return ticks;
  ticks.push({
    label: String(parts.year),
    atMin: minutesFromNow(input.nowMs, yearStart(input.nowMs, input.timeZone)),
    major: true,
  });
  ticks.push({
    label: String(parts.year + 1),
    atMin: minutesFromNow(
      input.nowMs,
      yearStart(addMonths(input.nowMs, 12, input.timeZone), input.timeZone),
    ),
    major: true,
  });
  return ticks;
}

export function calendarTracksFromBoards(input: {
  readonly boards: readonly CalendarBoard[];
  readonly accents: ReadonlyMap<string, PlanAccentId>;
  readonly visibilityOf: (plan: string) => PlanVisibility;
  readonly nowMs: number;
  readonly timeZone: string;
}): CalendarTrack[] {
  const tracks: CalendarTrack[] = [];
  for (const board of input.boards) {
    const accent = planAccentId(
      board.plan.plan,
      planAccentOverride(board.plan.plan, input.accents),
    );
    const visibility = input.visibilityOf(board.plan.plan);
    const finished = finishedCycles(board.cycleReviews);
    board.tracks.forEach((track, index) => {
      const rhythmMs = trackRhythmMs(track, index);
      const cadence = cadenceFromRhythm(rhythmMs);
      tracks.push({
        id: track.track,
        planId: board.plan.plan,
        label: `${board.plan.name} · ${formatTrackScaleLabel(rhythmMs)}`,
        scale: formatTrackScaleLabel(rhythmMs),
        cadence,
        accent,
        visibility,
        ticks: liveTicks({
          cadence,
          nowMs: input.nowMs,
          timeZone: input.timeZone,
        }),
        cycles: cyclesForTrack({
          track,
          board,
          finished,
          nowMs: input.nowMs,
          timeZone: input.timeZone,
        }),
      });
    });
  }
  return tracks;
}

export function trayGoalsFromBoards(input: {
  readonly boards: readonly CalendarBoard[];
  readonly queuedGoals: ReadonlySet<string>;
  readonly nowMs: number;
}): DesignGoal[] {
  const goals: DesignGoal[] = [];
  for (const board of input.boards) {
    const scheduled = new Set(board.schedule.map((row) => row.goal));
    const unfinishedGoals = unfinishedGoalIds(board, input.nowMs);
    for (const [id, record] of board.goals) {
      if (scheduled.has(id)) continue;
      goals.push(
        toDesignGoal({
          record,
          board,
          queued: input.queuedGoals.has(id),
          unfinished: unfinishedGoals.has(id),
        }),
      );
    }
  }
  return goals;
}

export function focusGoalsFromBoards(input: {
  readonly boards: readonly CalendarBoard[];
  readonly queuedGoals: ReadonlySet<string>;
  readonly nowMs: number;
}): DesignGoal[] {
  const goals: DesignGoal[] = [];
  for (const board of input.boards) {
    const current = currentCycleIds(board, input.nowMs);
    const scheduledNow = new Set(
      board.schedule
        .filter((row) => current.has(row.cycle))
        .map((row) => row.goal),
    );
    const unfinishedGoals = unfinishedGoalIds(board, input.nowMs);
    for (const id of scheduledNow) {
      const record = board.goals.get(id);
      if (record === undefined) continue;
      goals.push(
        toDesignGoal({
          record,
          board,
          queued: input.queuedGoals.has(id),
          unfinished: unfinishedGoals.has(id),
        }),
      );
    }
    for (const id of unfinishedGoals) {
      if (scheduledNow.has(id)) continue;
      const record = board.goals.get(id);
      if (record === undefined) continue;
      goals.push(
        toDesignGoal({
          record,
          board,
          queued: input.queuedGoals.has(id),
          unfinished: true,
        }),
      );
    }
  }
  return goals;
}

function cyclesForTrack(input: {
  readonly track: WireTrackRow;
  readonly board: CalendarBoard;
  readonly finished: ReadonlySet<string>;
  readonly nowMs: number;
  readonly timeZone: string;
}): CycleView[] {
  const cycles: CycleView[] = [];
  for (const cycle of input.track.cycles) {
    const bounds = cycleIntervalMs(cycle.interval);
    if (bounds === null) continue;
    const goals = input.board.schedule
      .filter((row) => row.cycle === cycle.cycle)
      .map((row) => input.board.goals.get(row.goal)?.title ?? "")
      .filter((title) => title.length > 0);
    const unfinished =
      bounds.endMs <= input.nowMs && !input.finished.has(cycle.cycle);
    cycles.push({
      id: cycle.cycle,
      title: chronometerTrackLabel({
        startMs: bounds.startMs,
        endMs: bounds.endMs,
        timeZone: input.timeZone,
      }),
      when: cycleSpanLabel({
        startMs: bounds.startMs,
        endMs: bounds.endMs,
        timeZone: input.timeZone,
      }),
      startLabel: cycleSpanLabel({
        startMs: bounds.startMs,
        endMs: bounds.startMs,
        timeZone: input.timeZone,
      }),
      endLabel: cycleSpanLabel({
        startMs: bounds.endMs,
        endMs: bounds.endMs,
        timeZone: input.timeZone,
      }),
      goals,
      remaining: remainingTimeLabel({
        endMs: bounds.endMs,
        nowMs: input.nowMs,
      }),
      unfinished,
      startMin: minutesFromNow(input.nowMs, bounds.startMs),
      durationMin: Math.max(1, (bounds.endMs - bounds.startMs) / MS_PER_MINUTE),
    });
  }
  return cycles;
}

export function goalViewFromBoard(input: {
  readonly board: CalendarBoard;
  readonly goalId: string;
  readonly queued: boolean;
  readonly nowMs: number;
}): DesignGoal | null {
  const record = input.board.goals.get(input.goalId);
  if (record === undefined) return null;
  return toDesignGoal({
    record,
    board: input.board,
    queued: input.queued,
    unfinished: unfinishedGoalIds(input.board, input.nowMs).has(input.goalId),
  });
}

function toDesignGoal(input: {
  readonly record: GoalRecord;
  readonly board: CalendarBoard;
  readonly queued: boolean;
  readonly unfinished: boolean;
}): DesignGoal {
  const parent = input.board.parents.find(
    (link) => link.child === input.record.id,
  );
  const outcome = input.board.goalOutcomes.find(
    (row) => row.goal === input.record.id,
  );
  return {
    id: input.record.id,
    title: input.record.title,
    state: designGoalState(input.record.state, input.unfinished),
    queued: input.queued,
    parentId: parent === undefined ? "" : parent.parent,
    sequence: "",
    description: input.record.description,
    outcome: outcome === undefined ? "" : outcome.outcome,
  };
}

function finishedCycles(
  reviews: readonly CycleReviewRow[],
): ReadonlySet<string> {
  const finished = new Set<string>();
  for (const row of reviews) {
    if (row.finished) finished.add(row.cycle);
  }
  return finished;
}

function unfinishedGoalIds(
  board: CalendarBoard,
  nowMs: number,
): ReadonlySet<string> {
  const finished = finishedCycles(board.cycleReviews);
  const unfinishedCycles = new Set<string>();
  for (const track of board.tracks) {
    for (const cycle of track.cycles) {
      const bounds = cycleIntervalMs(cycle.interval);
      if (bounds === null) continue;
      if (bounds.endMs <= nowMs && !finished.has(cycle.cycle)) {
        unfinishedCycles.add(cycle.cycle);
      }
    }
  }
  const goals = new Set<string>();
  for (const row of board.schedule) {
    if (!unfinishedCycles.has(row.cycle)) continue;
    const record = board.goals.get(row.goal);
    if (record === undefined || isFinished(record.state)) continue;
    goals.add(row.goal);
  }
  return goals;
}

function currentCycleIds(
  board: CalendarBoard,
  nowMs: number,
): ReadonlySet<string> {
  const current = new Set<string>();
  for (const track of board.tracks) {
    for (const cycle of track.cycles) {
      const bounds = cycleIntervalMs(cycle.interval);
      if (bounds === null) continue;
      if (bounds.startMs <= nowMs && nowMs < bounds.endMs) {
        current.add(cycle.cycle);
      }
    }
  }
  return current;
}

function medianPositive(values: readonly number[]): number {
  const sorted = [...values].sort((left, right) => left - right);
  const mid = Math.floor(sorted.length / 2);
  const evenHigh = sorted[mid];
  const evenLow = sorted[mid - 1];
  if (sorted.length % 2 === 1) {
    if (evenHigh === undefined) return MS_PER_DAY;
    return evenHigh;
  }
  if (evenLow === undefined || evenHigh === undefined) return MS_PER_DAY;
  return (evenLow + evenHigh) / 2;
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

function weekday(instantMs: number, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat("en-GB", {
      timeZone,
      weekday: "short",
    })
      .format(new Date(instantMs))
      .toUpperCase();
  } catch {
    return "";
  }
}

function monthLabel(month: number): string {
  const months = [
    "JAN",
    "FEB",
    "MAR",
    "APR",
    "MAY",
    "JUN",
    "JUL",
    "AUG",
    "SEP",
    "OCT",
    "NOV",
    "DEC",
  ];
  const label = months[month - 1];
  return label === undefined ? String(month) : label;
}

function weekLabel(instantMs: number, timeZone: string): string {
  const week = isoWeekNumber(instantMs, timeZone);
  if (week === null) return "W";
  return `W${pad(week)}`;
}

function hourStart(instantMs: number, timeZone: string): number {
  const start = floorLocalHoursMs({
    instantMs,
    stepHours: 1,
    timeZone,
  });
  return start === null ? instantMs : start;
}

function dayStart(instantMs: number, timeZone: string): number {
  const start = startOfLocalDayMs(instantMs, timeZone);
  return start === null ? instantMs : start;
}

function weekStart(instantMs: number, timeZone: string): number {
  const start = startOfLocalIsoWeekMs(instantMs, timeZone);
  return start === null ? instantMs : start;
}

function monthStart(instantMs: number, timeZone: string): number {
  const midnight = startOfLocalDayMs(instantMs, timeZone);
  if (midnight === null) return instantMs;
  const parts = localPartsInZone(midnight, timeZone);
  if (parts === null) return midnight;
  const start = addLocalDaysMs({
    instantMs: midnight,
    days: 1 - parts.day,
    timeZone,
  });
  return start === null ? midnight : start;
}

function yearStart(instantMs: number, timeZone: string): number {
  const month = monthStart(instantMs, timeZone);
  const parts = localPartsInZone(month, timeZone);
  if (parts === null) return month;
  const start = resolveLocalStamp(
    {
      year: parts.year,
      month: 1,
      day: 1,
      hour: 0,
      minute: 0,
      second: 0,
    },
    timeZone,
  );
  return start === null ? month : start;
}

function addMonths(
  instantMs: number,
  months: number,
  timeZone: string,
): number {
  const parts = localPartsInZone(instantMs, timeZone);
  if (parts === null) return instantMs;
  const monthIndex = parts.month - 1 + months;
  const year = parts.year + Math.floor(monthIndex / 12);
  const month = ((monthIndex % 12) + 12) % 12;
  const day = Math.min(parts.day, daysInMonth(year, month + 1));
  const resolved = resolveLocalStamp(
    {
      year,
      month: month + 1,
      day,
      hour: parts.hour,
      minute: parts.minute,
      second: parts.second,
    },
    timeZone,
  );
  return resolved === null ? instantMs : resolved;
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}
