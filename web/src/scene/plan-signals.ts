import { resolveInstantMs } from "../domain/datetime.ts";
import type { DependencyEdge } from "../domain/dependencies.ts";
import { type GoalRecord, isFinished } from "../domain/goals.ts";
import type { DueRow, SchedulePlacement } from "../domain/schedule.ts";
import { findCycleTrack, type WireTrackRow } from "../domain/tracks.ts";
import { cycleBoundsMs } from "./projection.ts";

export type PlanDueAnchor = {
  readonly goal: string;
  readonly track: string;
  readonly cycle: string;
  readonly dueMs: number;
  readonly strain: boolean;
};

export type PlanTensionEdge = {
  readonly edge: DependencyEdge;
  readonly blockerCycle: string;
  readonly blockedCycle: string;
};

export type PlanUbTarget =
  | {
      readonly kind: "cycle";
      readonly cycle: string;
      readonly track: string;
      readonly instantMs: number;
      readonly unfinishedCount: number;
    }
  | {
      readonly kind: "goal";
      readonly goal: string;
      readonly track: string | null;
      readonly instantMs: number;
    };

export function planDueAnchors(input: {
  readonly dues: readonly DueRow[];
  readonly schedule: readonly SchedulePlacement[];
  readonly tracks: readonly WireTrackRow[];
  readonly goals: ReadonlyMap<string, GoalRecord>;
  readonly nowMs: number;
}): readonly PlanDueAnchor[] {
  const scheduleByGoal = scheduleMap(input.schedule);
  const anchors: PlanDueAnchor[] = [];
  for (const row of input.dues) {
    const cycle = scheduleByGoal.get(row.goal);
    if (cycle === undefined) continue;
    const track = findCycleTrack(input.tracks, cycle);
    if (track === null) continue;
    const dueMs = resolveInstantMs(row.due);
    if (dueMs === null) continue;
    const bounds = cycleBoundsOnTracks(input.tracks, cycle);
    const record = input.goals.get(row.goal);
    const unfinished = record === undefined || !isFinished(record.state);
    const overdue = unfinished && dueMs < input.nowMs;
    const scheduledPastDue =
      unfinished && bounds !== null && bounds.startMs > dueMs;
    anchors.push({
      goal: row.goal,
      track,
      cycle,
      dueMs,
      strain: overdue || scheduledPastDue,
    });
  }
  anchors.sort((left, right) => {
    if (left.dueMs !== right.dueMs) return left.dueMs - right.dueMs;
    return left.goal.localeCompare(right.goal);
  });
  return anchors;
}

export function planTensionEdges(input: {
  readonly blocks: readonly DependencyEdge[];
  readonly schedule: readonly SchedulePlacement[];
  readonly tracks: readonly WireTrackRow[];
  readonly goals: ReadonlyMap<string, GoalRecord>;
}): readonly PlanTensionEdge[] {
  const scheduleByGoal = scheduleMap(input.schedule);
  const found: PlanTensionEdge[] = [];
  for (const edge of input.blocks) {
    const blockerGoal = input.goals.get(edge.blocker);
    const blockedGoal = input.goals.get(edge.blocked);
    if (
      (blockerGoal !== undefined && isFinished(blockerGoal.state)) ||
      (blockedGoal !== undefined && isFinished(blockedGoal.state))
    ) {
      continue;
    }
    const blockerCycle = scheduleByGoal.get(edge.blocker);
    const blockedCycle = scheduleByGoal.get(edge.blocked);
    if (blockerCycle === undefined || blockedCycle === undefined) continue;
    const blockerBounds = cycleBoundsOnTracks(input.tracks, blockerCycle);
    const blockedBounds = cycleBoundsOnTracks(input.tracks, blockedCycle);
    if (blockerBounds === null || blockedBounds === null) continue;
    if (blockedBounds.startMs >= blockerBounds.startMs) continue;
    found.push({
      edge,
      blockerCycle,
      blockedCycle,
    });
  }
  found.sort((left, right) => {
    const blocker = left.edge.blocker.localeCompare(right.edge.blocker);
    if (blocker !== 0) return blocker;
    return left.edge.blocked.localeCompare(right.edge.blocked);
  });
  return found;
}

export function planUnfinishedBusiness(input: {
  readonly reviewableCycles: ReadonlySet<string>;
  readonly tracks: readonly WireTrackRow[];
  readonly schedule: readonly SchedulePlacement[];
  readonly dues: readonly DueRow[];
  readonly goals: ReadonlyMap<string, GoalRecord>;
  readonly nowMs: number;
}): readonly PlanUbTarget[] {
  const targets: PlanUbTarget[] = [];
  for (const track of input.tracks) {
    for (const cycle of track.cycles) {
      if (!input.reviewableCycles.has(cycle.cycle)) continue;
      const bounds = cycleBoundsMs(cycle);
      if (bounds === null) continue;
      const occupants = input.schedule.filter(
        (row) => row.cycle === cycle.cycle,
      );
      let unfinishedCount = 0;
      for (const occupant of occupants) {
        const goal = input.goals.get(occupant.goal);
        if (goal === undefined) continue;
        if (!isFinished(goal.state)) unfinishedCount += 1;
      }
      targets.push({
        kind: "cycle",
        cycle: cycle.cycle,
        track: track.track,
        instantMs: (bounds.startMs + bounds.endMs) / 2,
        unfinishedCount,
      });
    }
  }
  const dueByGoal = dueMap(input.dues);
  const scheduleByGoal = scheduleMap(input.schedule);
  for (const [goalId, record] of input.goals) {
    if (isFinished(record.state)) continue;
    const due = dueByGoal.get(goalId);
    if (due === undefined) continue;
    const dueMs = resolveInstantMs(due);
    if (dueMs === null || dueMs >= input.nowMs) continue;
    const cycle = scheduleByGoal.get(goalId);
    const track =
      cycle === undefined ? null : findCycleTrack(input.tracks, cycle);
    targets.push({
      kind: "goal",
      goal: goalId,
      track,
      instantMs: dueMs,
    });
  }
  targets.sort((left, right) => {
    if (left.instantMs !== right.instantMs) {
      return left.instantMs - right.instantMs;
    }
    if (left.kind !== right.kind) return left.kind.localeCompare(right.kind);
    if (left.kind === "cycle" && right.kind === "cycle") {
      return left.cycle.localeCompare(right.cycle);
    }
    if (left.kind === "goal" && right.kind === "goal") {
      return left.goal.localeCompare(right.goal);
    }
    return 0;
  });
  return targets;
}

export const PLAN_TINT_VARS: readonly string[] = [
  "--wt-plan-teal-solid",
  "--wt-plan-emerald-solid",
  "--wt-plan-cobalt-solid",
  "--wt-plan-plum-solid",
  "--wt-plan-berry-solid",
  "--wt-plan-amber-solid",
  "--wt-plan-terracotta-solid",
  "--wt-plan-slate-solid",
];

export type PlanSignals = {
  readonly dues: readonly PlanDueAnchor[];
  readonly tensions: readonly PlanTensionEdge[];
  readonly unfinished: readonly PlanUbTarget[];
};

export function computePlanSignals(input: {
  readonly dues: readonly DueRow[];
  readonly schedule: readonly SchedulePlacement[];
  readonly tracks: readonly WireTrackRow[];
  readonly goals: ReadonlyMap<string, GoalRecord>;
  readonly blocks: readonly DependencyEdge[];
  readonly reviewableCycles: ReadonlySet<string>;
  readonly nowMs: number;
}): PlanSignals {
  return {
    dues: planDueAnchors({
      dues: input.dues,
      schedule: input.schedule,
      tracks: input.tracks,
      goals: input.goals,
      nowMs: input.nowMs,
    }),
    tensions: planTensionEdges({
      blocks: input.blocks,
      schedule: input.schedule,
      tracks: input.tracks,
      goals: input.goals,
    }),
    unfinished: planUnfinishedBusiness({
      reviewableCycles: input.reviewableCycles,
      tracks: input.tracks,
      schedule: input.schedule,
      dues: input.dues,
      goals: input.goals,
      nowMs: input.nowMs,
    }),
  };
}

export const UB_BADGE_HALF = 11;
export const NOW_TICK_HALF = 12;
export const UB_NOW_LANE_GAP = 6;

export function ubTrackerPinX(input: {
  readonly direction: "up" | "down" | "here";
  readonly basePinX: number;
  readonly nowTick: {
    readonly x: number;
    readonly direction: "up" | "down";
  } | null;
}): number {
  if (input.direction === "here" || input.nowTick === null) {
    return input.basePinX;
  }
  if (input.nowTick.direction !== input.direction) {
    return input.basePinX;
  }
  const laneLeft =
    input.nowTick.x - NOW_TICK_HALF - UB_NOW_LANE_GAP - UB_BADGE_HALF;
  return Math.min(input.basePinX, laneLeft);
}

export function planTintSlot(planId: string): number {
  let hash = 2166136261;
  for (let index = 0; index < planId.length; index += 1) {
    hash ^= planId.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) % PLAN_TINT_VARS.length;
}

function scheduleMap(
  schedule: readonly SchedulePlacement[],
): Map<string, string> {
  const mapped = new Map<string, string>();
  for (const row of schedule) mapped.set(row.goal, row.cycle);
  return mapped;
}

function dueMap(dues: readonly DueRow[]): Map<string, DueRow["due"]> {
  const mapped = new Map<string, DueRow["due"]>();
  for (const row of dues) mapped.set(row.goal, row.due);
  return mapped;
}

function cycleBoundsOnTracks(
  tracks: readonly WireTrackRow[],
  cycle: string,
): { readonly startMs: number; readonly endMs: number } | null {
  for (const track of tracks) {
    for (const row of track.cycles) {
      if (row.cycle !== cycle) continue;
      return cycleBoundsMs(row);
    }
  }
  return null;
}
