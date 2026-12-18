import { match } from "ts-pattern";
import {
  applyBacklogMutation,
  type BacklogMutation,
} from "../domain/backlog.ts";
import type { WireDateTime } from "../domain/datetime.ts";
import type { DependencyEdge } from "../domain/dependencies.ts";
import type { GoalRecord, GoalState } from "../domain/goals.ts";
import type { ParentLink } from "../domain/parents.ts";
import type { DueRow, SchedulePlacement } from "../domain/schedule.ts";
import type { CycleInterval, WireTrackRow } from "../domain/tracks.ts";
import {
  type Backlog,
  emptyBacklogState,
  replaceBacklogState,
} from "../model/backlog.ts";

export type BacklogCommand =
  | {
      readonly kind: "setGoal";
      readonly idempotencyKey: string;
      readonly goal: string;
      readonly title: string;
      readonly description: string;
    }
  | {
      readonly kind: "setState";
      readonly idempotencyKey: string;
      readonly goal: string;
      readonly state: GoalState;
    }
  | {
      readonly kind: "removeGoal";
      readonly idempotencyKey: string;
      readonly goal: string;
    }
  | {
      readonly kind: "addDependencyEdge";
      readonly idempotencyKey: string;
      readonly edge: DependencyEdge;
    }
  | {
      readonly kind: "removeDependencyEdge";
      readonly idempotencyKey: string;
      readonly edge: DependencyEdge;
    }
  | {
      readonly kind: "setParent";
      readonly idempotencyKey: string;
      readonly link: ParentLink;
    }
  | {
      readonly kind: "unsetParent";
      readonly idempotencyKey: string;
      readonly goal: string;
    }
  | {
      readonly kind: "addTrack";
      readonly idempotencyKey: string;
      readonly track: string;
      readonly index: number;
    }
  | {
      readonly kind: "removeTrack";
      readonly idempotencyKey: string;
      readonly track: string;
    }
  | {
      readonly kind: "moveTrack";
      readonly idempotencyKey: string;
      readonly track: string;
      readonly index: number;
    }
  | {
      readonly kind: "addCycle";
      readonly idempotencyKey: string;
      readonly track: string;
      readonly cycle: string;
      readonly interval: CycleInterval;
    }
  | {
      readonly kind: "removeCycle";
      readonly idempotencyKey: string;
      readonly cycle: string;
    }
  | {
      readonly kind: "setCycleInterval";
      readonly idempotencyKey: string;
      readonly cycle: string;
      readonly interval: CycleInterval;
    }
  | {
      readonly kind: "moveCycle";
      readonly idempotencyKey: string;
      readonly cycle: string;
      readonly track: string;
    }
  | {
      readonly kind: "setSchedule";
      readonly idempotencyKey: string;
      readonly placement: SchedulePlacement;
    }
  | {
      readonly kind: "unsetSchedule";
      readonly idempotencyKey: string;
      readonly goal: string;
    }
  | {
      readonly kind: "setDue";
      readonly idempotencyKey: string;
      readonly goal: string;
      readonly due: WireDateTime;
    }
  | {
      readonly kind: "unsetDue";
      readonly idempotencyKey: string;
      readonly goal: string;
    }
  | {
      readonly kind: "bulk";
      readonly idempotencyKey: string;
      readonly commands: readonly BacklogMutation[];
    };

export type DependencyCommand = Extract<
  BacklogCommand,
  { kind: "addDependencyEdge" | "removeDependencyEdge" }
>;

export type ParentCommand = Extract<
  BacklogCommand,
  { kind: "setParent" | "unsetParent" }
>;

export interface BacklogSync {
  readonly version: number;
  readonly goals: ReadonlyMap<string, GoalRecord>;
  readonly blocks: readonly DependencyEdge[];
  readonly parents: readonly ParentLink[];
  readonly tracks: readonly WireTrackRow[];
  readonly schedule: readonly SchedulePlacement[];
  readonly dues: readonly DueRow[];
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
  };
}

export function mutationFromCommand(command: BacklogCommand): BacklogMutation {
  return match(command)
    .with({ kind: "setGoal" }, (setGoal) => ({
      kind: "setGoal" as const,
      goal: setGoal.goal,
      title: setGoal.title,
      description: setGoal.description,
    }))
    .with({ kind: "setState" }, (setState) => ({
      kind: "setState" as const,
      goal: setState.goal,
      state: setState.state,
    }))
    .with({ kind: "removeGoal" }, (remove) => ({
      kind: "removeGoal" as const,
      goal: remove.goal,
    }))
    .with({ kind: "addDependencyEdge" }, (add) => ({
      kind: "addDependencyEdge" as const,
      edge: add.edge,
    }))
    .with({ kind: "removeDependencyEdge" }, (remove) => ({
      kind: "removeDependencyEdge" as const,
      edge: remove.edge,
    }))
    .with({ kind: "setParent" }, (setParent) => ({
      kind: "setParent" as const,
      link: setParent.link,
    }))
    .with({ kind: "unsetParent" }, (unset) => ({
      kind: "unsetParent" as const,
      goal: unset.goal,
    }))
    .with({ kind: "addTrack" }, (add) => ({
      kind: "addTrack" as const,
      track: add.track,
      index: add.index,
    }))
    .with({ kind: "removeTrack" }, (remove) => ({
      kind: "removeTrack" as const,
      track: remove.track,
    }))
    .with({ kind: "moveTrack" }, (move) => ({
      kind: "moveTrack" as const,
      track: move.track,
      index: move.index,
    }))
    .with({ kind: "addCycle" }, (add) => ({
      kind: "addCycle" as const,
      track: add.track,
      cycle: add.cycle,
      interval: add.interval,
    }))
    .with({ kind: "removeCycle" }, (remove) => ({
      kind: "removeCycle" as const,
      cycle: remove.cycle,
    }))
    .with({ kind: "setCycleInterval" }, (setInterval) => ({
      kind: "setCycleInterval" as const,
      cycle: setInterval.cycle,
      interval: setInterval.interval,
    }))
    .with({ kind: "moveCycle" }, (move) => ({
      kind: "moveCycle" as const,
      cycle: move.cycle,
      track: move.track,
    }))
    .with({ kind: "setSchedule" }, (set) => ({
      kind: "setSchedule" as const,
      placement: set.placement,
    }))
    .with({ kind: "unsetSchedule" }, (unset) => ({
      kind: "unsetSchedule" as const,
      goal: unset.goal,
    }))
    .with({ kind: "setDue" }, (set) => ({
      kind: "setDue" as const,
      goal: set.goal,
      due: set.due,
    }))
    .with({ kind: "unsetDue" }, (unset) => ({
      kind: "unsetDue" as const,
      goal: unset.goal,
    }))
    .with({ kind: "bulk" }, (bulk) => ({
      kind: "bulk" as const,
      commands: bulk.commands,
    }))
    .exhaustive();
}

export function applyBacklogCommand(
  data: {
    readonly goals: ReadonlyMap<string, GoalRecord>;
    readonly blocks: readonly DependencyEdge[];
    readonly parents: readonly ParentLink[];
    readonly tracks: readonly WireTrackRow[];
    readonly schedule: readonly SchedulePlacement[];
    readonly dues: readonly DueRow[];
  },
  command: BacklogCommand,
): {
  readonly goals: ReadonlyMap<string, GoalRecord>;
  readonly blocks: readonly DependencyEdge[];
  readonly parents: readonly ParentLink[];
  readonly tracks: readonly WireTrackRow[];
  readonly schedule: readonly SchedulePlacement[];
  readonly dues: readonly DueRow[];
} {
  return applyBacklogMutation(data, mutationFromCommand(command));
}

/** Goal-map-only apply for callers that ignore blocks and parents. */
export function applyGoalCommand(
  goals: ReadonlyMap<string, GoalRecord>,
  command: Extract<
    BacklogCommand,
    { kind: "setGoal" | "setState" | "removeGoal" }
  >,
): ReadonlyMap<string, GoalRecord> {
  return applyBacklogCommand(
    {
      goals,
      blocks: [],
      parents: [],
      tracks: [],
      schedule: [],
      dues: [],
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
    },
    command,
  );
  return { parents: next.parents, blocks: next.blocks };
}

type BacklogData = {
  readonly goals: ReadonlyMap<string, GoalRecord>;
  readonly blocks: readonly DependencyEdge[];
  readonly parents: readonly ParentLink[];
  readonly tracks: readonly WireTrackRow[];
  readonly schedule: readonly SchedulePlacement[];
  readonly dues: readonly DueRow[];
};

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
  pending: readonly BacklogCommand[],
): ReadonlyMap<string, GoalRecord> {
  return applyPending(
    { goals, blocks, parents, tracks, schedule, dues },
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

export function dropPendingHead(sync: BacklogSync): BacklogSync {
  return {
    version: sync.version,
    goals: sync.goals,
    blocks: sync.blocks,
    parents: sync.parents,
    tracks: sync.tracks,
    schedule: sync.schedule,
    dues: sync.dues,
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
    },
    version,
    goals,
    blocks,
    parents,
    tracks,
    schedule,
    dues,
  );
  return {
    version: next.version,
    goals: next.goals,
    blocks: next.blocks,
    parents: next.parents,
    tracks: next.tracks,
    schedule: next.schedule,
    dues: next.dues,
    pending: sync.pending,
  };
}
