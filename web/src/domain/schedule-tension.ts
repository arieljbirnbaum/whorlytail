import { findCyclePlacement } from "./cycle-geometry.ts";
import { resolveInstantMs } from "./datetime.ts";
import {
  blockedByGoals,
  blockedGoals,
  type DependencyEdge,
} from "./dependencies.ts";
import type { DueRow, SchedulePlacement } from "./schedule.ts";
import type { WireTrackRow } from "./tracks.ts";

export type ScheduleTension = {
  readonly pastDue: boolean;
  readonly blockedBeforeBlocker: boolean;
};

export function scheduleTension(input: {
  readonly goal: string;
  readonly cycle: string;
  readonly tracks: readonly WireTrackRow[];
  readonly schedule: readonly SchedulePlacement[];
  readonly dues: readonly DueRow[];
  readonly blocks: readonly DependencyEdge[];
}): ScheduleTension {
  const target = findCyclePlacement(input.tracks, input.cycle);
  if (target === null) {
    return { pastDue: false, blockedBeforeBlocker: false };
  }
  const dueRow = input.dues.find((row) => row.goal === input.goal);
  const dueMs = dueRow === undefined ? null : resolveInstantMs(dueRow.due);
  const pastDue = dueMs !== null && dueMs < target.interval.startMs;
  const blockedBeforeBlocker = dependencyOrderConflict({
    goal: input.goal,
    cycleStartMs: target.interval.startMs,
    tracks: input.tracks,
    schedule: input.schedule,
    blocks: input.blocks,
  });
  return { pastDue, blockedBeforeBlocker };
}

export function scheduleHasTension(tension: ScheduleTension): boolean {
  return tension.pastDue || tension.blockedBeforeBlocker;
}

function dependencyOrderConflict(input: {
  readonly goal: string;
  readonly cycleStartMs: number;
  readonly tracks: readonly WireTrackRow[];
  readonly schedule: readonly SchedulePlacement[];
  readonly blocks: readonly DependencyEdge[];
}): boolean {
  for (const blocker of blockedByGoals(input.goal, input.blocks)) {
    const placement = input.schedule.find((row) => row.goal === blocker);
    if (placement === undefined) continue;
    const blockerCycle = findCyclePlacement(input.tracks, placement.cycle);
    if (blockerCycle === null) continue;
    if (input.cycleStartMs < blockerCycle.interval.startMs) return true;
  }
  for (const blocked of blockedGoals(input.goal, input.blocks)) {
    const placement = input.schedule.find((row) => row.goal === blocked);
    if (placement === undefined) continue;
    const blockedCycle = findCyclePlacement(input.tracks, placement.cycle);
    if (blockedCycle === null) continue;
    if (blockedCycle.interval.startMs < input.cycleStartMs) return true;
  }
  return false;
}
