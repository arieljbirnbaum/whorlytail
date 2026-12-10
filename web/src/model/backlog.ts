import { type DependencyEdge, sameEdge } from "../domain/dependencies.ts";
import { type GoalRecord, sameGoal } from "../domain/goals.ts";
import {
  type DueRow,
  mergeDueRows,
  mergePlacements,
  type SchedulePlacement,
} from "../domain/schedule.ts";
import { mergeTrackRows, type WireTrackRow } from "../domain/tracks.ts";

export interface Backlog {
  readonly version: number;
  readonly goals: ReadonlyMap<string, GoalRecord>;
  readonly blocks: readonly DependencyEdge[];
  readonly tracks: readonly WireTrackRow[];
  readonly schedule: readonly SchedulePlacement[];
  readonly dues: readonly DueRow[];
}

export function emptyBacklogState(): Backlog {
  return {
    version: 0,
    goals: new Map(),
    blocks: [],
    tracks: [],
    schedule: [],
    dues: [],
  };
}

export function mergeGoalRecords(
  previous: ReadonlyMap<string, GoalRecord>,
  incoming: ReadonlyMap<string, GoalRecord>,
): Map<string, GoalRecord> {
  const next = new Map<string, GoalRecord>();
  for (const [id, record] of incoming) {
    const existing = previous.get(id);
    if (existing !== undefined && sameGoal(existing, record))
      next.set(id, existing);
    else next.set(id, record);
  }
  return next;
}

export function mergeEdges(
  previous: readonly DependencyEdge[],
  incoming: readonly DependencyEdge[],
): readonly DependencyEdge[] {
  const prior = previous.filter((edge) =>
    incoming.some((item) => sameEdge(item, edge)),
  );
  const merged = incoming.map((edge) => {
    const existing = prior.find((item) => sameEdge(item, edge));
    return existing ?? edge;
  });
  return [...merged].sort(compareEdges);
}

export function replaceBacklogState(
  state: Backlog,
  version: number,
  goals: ReadonlyMap<string, GoalRecord>,
  blocks: readonly DependencyEdge[],
  tracks: readonly WireTrackRow[],
  schedule: readonly SchedulePlacement[],
  dues: readonly DueRow[],
): Backlog {
  return {
    version,
    goals: mergeGoalRecords(state.goals, goals),
    blocks: mergeEdges(state.blocks, blocks),
    tracks: mergeTrackRows(state.tracks, tracks),
    schedule: mergePlacements(state.schedule, schedule),
    dues: mergeDueRows(state.dues, dues),
  };
}

function compareEdges(left: DependencyEdge, right: DependencyEdge): number {
  return (
    left.blocker.localeCompare(right.blocker) ||
    left.blocked.localeCompare(right.blocked)
  );
}
