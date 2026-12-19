import { type DependencyEdge, sameEdge } from "../domain/dependencies.ts";
import { type GoalRecord, sameGoal } from "../domain/goals.ts";
import { type ParentLink, sameParentLink } from "../domain/parents.ts";
import {
  emptyReviewPlanNotes,
  type ReviewPlanNotes,
} from "../domain/review.ts";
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
  readonly parents: readonly ParentLink[];
  readonly tracks: readonly WireTrackRow[];
  readonly schedule: readonly SchedulePlacement[];
  readonly dues: readonly DueRow[];
  readonly notes: ReviewPlanNotes;
}

export function emptyBacklogState(): Backlog {
  return {
    version: 0,
    goals: new Map(),
    blocks: [],
    parents: [],
    tracks: [],
    schedule: [],
    dues: [],
    notes: emptyReviewPlanNotes(),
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

export function mergeParents(
  previous: readonly ParentLink[],
  incoming: readonly ParentLink[],
): readonly ParentLink[] {
  const prior = previous.filter((link) =>
    incoming.some((item) => sameParentLink(item, link)),
  );
  const merged = incoming.map((link) => {
    const existing = prior.find((item) => sameParentLink(item, link));
    return existing ?? link;
  });
  return [...merged].sort(compareParentLinks);
}

export function replaceBacklogState(
  state: Backlog,
  version: number,
  goals: ReadonlyMap<string, GoalRecord>,
  blocks: readonly DependencyEdge[],
  parents: readonly ParentLink[],
  tracks: readonly WireTrackRow[],
  schedule: readonly SchedulePlacement[],
  dues: readonly DueRow[],
  notes: ReviewPlanNotes,
): Backlog {
  return {
    version,
    goals: mergeGoalRecords(state.goals, goals),
    blocks: mergeEdges(state.blocks, blocks),
    parents: mergeParents(state.parents, parents),
    tracks: mergeTrackRows(state.tracks, tracks),
    schedule: mergePlacements(state.schedule, schedule),
    dues: mergeDueRows(state.dues, dues),
    notes,
  };
}

function compareEdges(left: DependencyEdge, right: DependencyEdge): number {
  return (
    left.blocker.localeCompare(right.blocker) ||
    left.blocked.localeCompare(right.blocked)
  );
}

function compareParentLinks(left: ParentLink, right: ParentLink): number {
  return (
    left.child.localeCompare(right.child) ||
    left.parent.localeCompare(right.parent)
  );
}
