import {
  applyBacklogMutation,
  type BacklogData,
  type BacklogMutation,
} from "../domain/backlog.ts";
import type { DependencyEdge } from "../domain/dependencies.ts";
import type { GoalRecord } from "../domain/goals.ts";
import type { ParentLink } from "../domain/parents.ts";
import {
  emptyReviewPlanNotes,
  type ReviewPlanNotes,
} from "../domain/review.ts";
import type { DueRow, SchedulePlacement } from "../domain/schedule.ts";
import type { WireTrackRow } from "../domain/tracks.ts";
import {
  type Backlog,
  emptyBacklogState,
  replaceBacklogState,
} from "../model/backlog.ts";

export type BacklogCommand = {
  readonly idempotencyKey: string;
  readonly mutation: BacklogMutation;
};

export type DependencyCommand = {
  readonly idempotencyKey: string;
  readonly mutation: Extract<
    BacklogMutation,
    { kind: "addDependencyEdge" | "removeDependencyEdge" }
  >;
};

export type ParentCommand = {
  readonly idempotencyKey: string;
  readonly mutation: Extract<
    BacklogMutation,
    { kind: "setParent" | "unsetParent" }
  >;
};

export type GoalCommand = {
  readonly idempotencyKey: string;
  readonly mutation: Extract<
    BacklogMutation,
    { kind: "setGoal" | "setState" | "removeGoal" }
  >;
};

export interface BacklogSync {
  readonly version: number;
  readonly goals: ReadonlyMap<string, GoalRecord>;
  readonly blocks: readonly DependencyEdge[];
  readonly parents: readonly ParentLink[];
  readonly tracks: readonly WireTrackRow[];
  readonly schedule: readonly SchedulePlacement[];
  readonly dues: readonly DueRow[];
  readonly notes: ReviewPlanNotes;
  readonly pending: readonly BacklogCommand[];
}

export function emptyBacklog(): BacklogSync {
  const state = emptyBacklogState();
  return {
    version: state.version,
    goals: state.goals,
    blocks: state.blocks,
    parents: state.parents,
    tracks: state.tracks,
    schedule: state.schedule,
    dues: state.dues,
    notes: state.notes,
    pending: [],
  };
}

export function backlogState(sync: BacklogSync): Backlog {
  return {
    version: sync.version,
    goals: sync.goals,
    blocks: sync.blocks,
    parents: sync.parents,
    tracks: sync.tracks,
    schedule: sync.schedule,
    dues: sync.dues,
    notes: sync.notes,
  };
}

export function applyBacklogCommand(
  data: BacklogData,
  command: BacklogCommand,
): BacklogData {
  return applyBacklogMutation(data, command.mutation);
}

/** Goal-map-only apply for callers that ignore blocks and parents. */
export function applyGoalCommand(
  goals: ReadonlyMap<string, GoalRecord>,
  command: GoalCommand,
): ReadonlyMap<string, GoalRecord> {
  return applyBacklogCommand(
    {
      goals,
      blocks: [],
      parents: [],
      tracks: [],
      schedule: [],
      dues: [],
      notes: emptyReviewPlanNotes(),
    },
    command,
  ).goals;
}

export function applyDependencyCommand(
  dependencies: readonly DependencyEdge[],
  command: DependencyCommand,
): readonly DependencyEdge[] {
  return applyBacklogCommand(
    {
      goals: new Map(),
      blocks: dependencies,
      parents: [],
      tracks: [],
      schedule: [],
      dues: [],
      notes: emptyReviewPlanNotes(),
    },
    command,
  ).blocks;
}

export function applyParentCommand(
  parents: readonly ParentLink[],
  blocks: readonly DependencyEdge[],
  command: ParentCommand,
): {
  readonly parents: readonly ParentLink[];
  readonly blocks: readonly DependencyEdge[];
} {
  const next = applyBacklogCommand(
    {
      goals: new Map(),
      blocks,
      parents,
      tracks: [],
      schedule: [],
      dues: [],
      notes: emptyReviewPlanNotes(),
    },
    command,
  );
  return { parents: next.parents, blocks: next.blocks };
}

function applyPending(
  data: BacklogData,
  pending: readonly BacklogCommand[],
): BacklogData {
  let next = data;
  for (const command of pending) next = applyBacklogCommand(next, command);
  return next;
}

function appliedSync(sync: BacklogSync): BacklogData {
  return applyPending(
    {
      goals: sync.goals,
      blocks: sync.blocks,
      parents: sync.parents,
      tracks: sync.tracks,
      schedule: sync.schedule,
      dues: sync.dues,
      notes: sync.notes,
    },
    sync.pending,
  );
}

export function overlayGoals(
  goals: ReadonlyMap<string, GoalRecord>,
  blocks: readonly DependencyEdge[],
  parents: readonly ParentLink[],
  tracks: readonly WireTrackRow[],
  schedule: readonly SchedulePlacement[],
  dues: readonly DueRow[],
  notes: ReviewPlanNotes,
  pending: readonly BacklogCommand[],
): ReadonlyMap<string, GoalRecord> {
  return applyPending(
    { goals, blocks, parents, tracks, schedule, dues, notes },
    pending,
  ).goals;
}

export function visibleBlocks(sync: BacklogSync): readonly DependencyEdge[] {
  return appliedSync(sync).blocks;
}

export function visibleParents(sync: BacklogSync): readonly ParentLink[] {
  return appliedSync(sync).parents;
}

export function visibleTracks(sync: BacklogSync): readonly WireTrackRow[] {
  return appliedSync(sync).tracks;
}

export function visibleSchedule(
  sync: BacklogSync,
): readonly SchedulePlacement[] {
  return appliedSync(sync).schedule;
}

export function visibleDues(sync: BacklogSync): readonly DueRow[] {
  return appliedSync(sync).dues;
}

export function visibleNotes(sync: BacklogSync): ReviewPlanNotes {
  return appliedSync(sync).notes;
}

export function dropPendingHead(sync: BacklogSync): BacklogSync {
  return {
    version: sync.version,
    goals: sync.goals,
    blocks: sync.blocks,
    parents: sync.parents,
    tracks: sync.tracks,
    schedule: sync.schedule,
    dues: sync.dues,
    notes: sync.notes,
    pending: sync.pending.slice(1),
  };
}

export function takeBacklog(sync: BacklogSync, version: number): BacklogSync {
  const command = sync.pending[0];
  if (command === undefined)
    return {
      version,
      goals: sync.goals,
      blocks: sync.blocks,
      parents: sync.parents,
      tracks: sync.tracks,
      schedule: sync.schedule,
      dues: sync.dues,
      notes: sync.notes,
      pending: sync.pending,
    };
  const next = applyBacklogCommand(
    {
      goals: sync.goals,
      blocks: sync.blocks,
      parents: sync.parents,
      tracks: sync.tracks,
      schedule: sync.schedule,
      dues: sync.dues,
      notes: sync.notes,
    },
    command,
  );
  return {
    version,
    goals: next.goals,
    blocks: next.blocks,
    parents: next.parents,
    tracks: next.tracks,
    schedule: next.schedule,
    dues: next.dues,
    notes: next.notes,
    pending: sync.pending.slice(1),
  };
}

export function replaceBacklog(
  sync: BacklogSync,
  version: number,
  goals: ReadonlyMap<string, GoalRecord>,
  blocks: readonly DependencyEdge[],
  parents: readonly ParentLink[],
  tracks: readonly WireTrackRow[],
  schedule: readonly SchedulePlacement[],
  dues: readonly DueRow[],
  notes: ReviewPlanNotes,
): BacklogSync {
  const next = replaceBacklogState(
    {
      version: sync.version,
      goals: sync.goals,
      blocks: sync.blocks,
      parents: sync.parents,
      tracks: sync.tracks,
      schedule: sync.schedule,
      dues: sync.dues,
      notes: sync.notes,
    },
    version,
    goals,
    blocks,
    parents,
    tracks,
    schedule,
    dues,
    notes,
  );
  return {
    version: next.version,
    goals: next.goals,
    blocks: next.blocks,
    parents: next.parents,
    tracks: next.tracks,
    schedule: next.schedule,
    dues: next.dues,
    notes: next.notes,
    pending: sync.pending,
  };
}
