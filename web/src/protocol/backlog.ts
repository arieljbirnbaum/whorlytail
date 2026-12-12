import { match } from "ts-pattern";
import { z } from "zod";
import {
  applyBacklogMutation,
  type BacklogMutation,
} from "../domain/backlog.ts";
import type { WireDateTime } from "../domain/datetime.ts";
import {
  type DependencyEdge,
  dependencyEdgeListSchema,
  dependencyEdgeSchema,
} from "../domain/dependencies.ts";
import {
  type GoalRecord,
  type GoalState,
  goalStateSchema,
} from "../domain/goals.ts";
import {
  type ParentLink,
  parentLinkListSchema,
  parentLinkSchema,
} from "../domain/parents.ts";
import {
  type DueRow,
  dueRowListSchema,
  type SchedulePlacement,
  schedulePlacementListSchema,
  schedulePlacementSchema,
} from "../domain/schedule.ts";
import {
  type CycleInterval,
  cycleIntervalSchema,
  type WireTrackRow,
  wireTrackListSchema,
} from "../domain/tracks.ts";
import { uniqueOn, versionSchema } from "../json.ts";
import {
  type Backlog,
  emptyBacklogState,
  mergeGoalRecords,
  replaceBacklogState,
} from "../model/backlog.ts";
import { postJson } from "../transport.ts";
import {
  parseVersioned,
  parseWriteAccepted,
  type WriteRpcResult,
} from "./account.ts";
import type { Failure } from "./failure.ts";
import { asFailure, type CallResult, decodeTransport } from "./result.ts";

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

function mutationOf(command: BacklogCommand): BacklogMutation {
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
  return applyBacklogMutation(data, mutationOf(command));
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

export function overlayGoals(
  goals: ReadonlyMap<string, GoalRecord>,
  blocks: readonly DependencyEdge[],
  parents: readonly ParentLink[],
  tracks: readonly WireTrackRow[],
  schedule: readonly SchedulePlacement[],
  dues: readonly DueRow[],
  pending: readonly BacklogCommand[],
): ReadonlyMap<string, GoalRecord> {
  let data = { goals, blocks, parents, tracks, schedule, dues };
  for (const command of pending) data = applyBacklogCommand(data, command);
  return data.goals;
}

export function visibleBlocks(sync: BacklogSync): readonly DependencyEdge[] {
  let data = {
    goals: sync.goals,
    blocks: sync.blocks,
    parents: sync.parents,
    tracks: sync.tracks,
    schedule: sync.schedule,
    dues: sync.dues,
  };
  for (const command of sync.pending) data = applyBacklogCommand(data, command);
  return data.blocks;
}

export function visibleParents(sync: BacklogSync): readonly ParentLink[] {
  let data = {
    goals: sync.goals,
    blocks: sync.blocks,
    parents: sync.parents,
    tracks: sync.tracks,
    schedule: sync.schedule,
    dues: sync.dues,
  };
  for (const command of sync.pending) data = applyBacklogCommand(data, command);
  return data.parents;
}

export function visibleTracks(sync: BacklogSync): readonly WireTrackRow[] {
  let data = {
    goals: sync.goals,
    blocks: sync.blocks,
    parents: sync.parents,
    tracks: sync.tracks,
    schedule: sync.schedule,
    dues: sync.dues,
  };
  for (const command of sync.pending) data = applyBacklogCommand(data, command);
  return data.tracks;
}

export function visibleSchedule(
  sync: BacklogSync,
): readonly SchedulePlacement[] {
  let data = {
    goals: sync.goals,
    blocks: sync.blocks,
    parents: sync.parents,
    tracks: sync.tracks,
    schedule: sync.schedule,
    dues: sync.dues,
  };
  for (const command of sync.pending) data = applyBacklogCommand(data, command);
  return data.schedule;
}

export function visibleDues(sync: BacklogSync): readonly DueRow[] {
  let data = {
    goals: sync.goals,
    blocks: sync.blocks,
    parents: sync.parents,
    tracks: sync.tracks,
    schedule: sync.schedule,
    dues: sync.dues,
  };
  for (const command of sync.pending) data = applyBacklogCommand(data, command);
  return data.dues;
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

export const wireGoalSchema = z.strictObject({
  goal: z.string(),
  state: goalStateSchema,
  title: z.string(),
  description: z.string(),
});

export type WireGoal = z.infer<typeof wireGoalSchema>;

export const wireGoalListSchema = z
  .array(wireGoalSchema)
  .refine(uniqueOn<WireGoal, "goal">("goal"));

export function parseGoalList(value: unknown): readonly WireGoal[] | null {
  const parsed = wireGoalListSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export function recordsFromWire(
  goals: readonly WireGoal[],
): Map<string, GoalRecord> {
  const records = new Map<string, GoalRecord>();
  for (const goal of goals) {
    records.set(goal.goal, {
      id: goal.goal,
      state: goal.state,
      title: goal.title,
      description: goal.description,
    });
  }
  return records;
}

export type GoalsRead =
  | { readonly kind: "unmodified"; readonly version: number }
  | {
      readonly kind: "snapshot";
      readonly version: number;
      readonly goals: readonly WireGoal[];
    };

export type GoalsQueryFailure = Failure;
export type GoalsQueryResult = CallResult<GoalsRead, GoalsQueryFailure>;

export function parseGoalsRead(body: unknown): GoalsRead {
  const read = parseVersioned(body);
  if (read.kind === "unmodified")
    return { kind: "unmodified", version: read.version };
  const goals = parseGoalList(read.result);
  if (goals === null) throw new Error("unreadable goal list");
  return { kind: "snapshot", version: read.version, goals };
}

export async function queryGoals(
  apiOrigin: string,
  plan: string,
  version: number | null,
): Promise<GoalsQueryResult> {
  return decodeTransport(
    await postJson(apiOrigin, "/query", goalsQuery(plan, version)),
    parseGoalsRead,
    asFailure,
  );
}

export async function backlogRpc(
  apiOrigin: string,
  plan: string,
  command: BacklogCommand,
  version: number,
): Promise<WriteRpcResult> {
  return decodeTransport(
    await postJson(apiOrigin, "/rpc", backlogBody(plan, command, version)),
    parseWriteAccepted,
    asFailure,
  );
}

export function parseBlockList(
  value: unknown,
): readonly DependencyEdge[] | null {
  const parsed = dependencyEdgeListSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export type BlocksRead =
  | { readonly kind: "unmodified"; readonly version: number }
  | {
      readonly kind: "snapshot";
      readonly version: number;
      readonly blocks: readonly DependencyEdge[];
    };

export type BlocksQueryFailure = Failure;
export type BlocksQueryResult = CallResult<BlocksRead, BlocksQueryFailure>;

export function parseParentList(value: unknown): readonly ParentLink[] | null {
  const parsed = parentLinkListSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export type ParentsRead =
  | { readonly kind: "unmodified"; readonly version: number }
  | {
      readonly kind: "snapshot";
      readonly version: number;
      readonly parents: readonly ParentLink[];
    };

export type ParentsQueryFailure = Failure;
export type ParentsQueryResult = CallResult<ParentsRead, ParentsQueryFailure>;

export type TracksRead =
  | { readonly kind: "unmodified"; readonly version: number }
  | {
      readonly kind: "snapshot";
      readonly version: number;
      readonly tracks: readonly WireTrackRow[];
    };

export type TracksQueryFailure = Failure;
export type TracksQueryResult = CallResult<TracksRead, TracksQueryFailure>;

export type ScheduleRead =
  | { readonly kind: "unmodified"; readonly version: number }
  | {
      readonly kind: "snapshot";
      readonly version: number;
      readonly schedule: readonly SchedulePlacement[];
    };

export type ScheduleQueryFailure = Failure;
export type ScheduleQueryResult = CallResult<
  ScheduleRead,
  ScheduleQueryFailure
>;

export type DuesRead =
  | { readonly kind: "unmodified"; readonly version: number }
  | {
      readonly kind: "snapshot";
      readonly version: number;
      readonly dues: readonly DueRow[];
    };

export type DuesQueryFailure = Failure;
export type DuesQueryResult = CallResult<DuesRead, DuesQueryFailure>;

export type BacklogPairDecision =
  | { readonly kind: "keep"; readonly version: number }
  | {
      readonly kind: "replace";
      readonly version: number;
      readonly goals: readonly WireGoal[];
      readonly blocks: readonly DependencyEdge[];
      readonly parents: readonly ParentLink[];
      readonly tracks: readonly WireTrackRow[];
      readonly schedule: readonly SchedulePlacement[];
      readonly dues: readonly DueRow[];
    }
  | { readonly kind: "retry" }
  | { readonly kind: "fail"; readonly notice: string };

const backlogDesyncNotice =
  "The server confirmed a backlog this tab does not have.";
const blocksDesyncNotice =
  "The server confirmed a block list this tab does not have.";
const parentsDesyncNotice =
  "The server confirmed a parent list this tab does not have.";
const tracksDesyncNotice =
  "The server confirmed a track list this tab does not have.";
const scheduleDesyncNotice =
  "The server confirmed a schedule this tab does not have.";
const duesDesyncNotice =
  "The server confirmed a due list this tab does not have.";

type VersionedSlice =
  | { readonly kind: "unmodified"; readonly version: number }
  | { readonly kind: "snapshot"; readonly version: number };

/**
 * Combine goals, blocks, parents, tracks, schedule, and dues reads that share one plan log.
 * Matching snapshots replace local state. Matching unmodified keeps it.
 * Mixed shapes or disagreeing versions ask the caller to refetch without a version.
 */
export function decideBacklogPair(input: {
  readonly localVersion: number;
  readonly goals: GoalsRead;
  readonly blocks: BlocksRead;
  readonly parents: ParentsRead;
  readonly tracks: TracksRead;
  readonly schedule: ScheduleRead;
  readonly dues: DuesRead;
}): BacklogPairDecision {
  const slices: readonly {
    readonly read: VersionedSlice;
    readonly notice: string;
  }[] = [
    { read: input.goals, notice: backlogDesyncNotice },
    { read: input.blocks, notice: blocksDesyncNotice },
    { read: input.parents, notice: parentsDesyncNotice },
    { read: input.tracks, notice: tracksDesyncNotice },
    { read: input.schedule, notice: scheduleDesyncNotice },
    { read: input.dues, notice: duesDesyncNotice },
  ];
  const allUnmodified = slices.every(
    (slice) => slice.read.kind === "unmodified",
  );
  if (allUnmodified) {
    for (const slice of slices) {
      if (slice.read.version !== input.localVersion)
        return { kind: "fail", notice: slice.notice };
    }
    return { kind: "keep", version: input.localVersion };
  }
  const allSnapshots = slices.every((slice) => slice.read.kind === "snapshot");
  if (!allSnapshots) return { kind: "retry" };
  const version = input.goals.version;
  for (const slice of slices) {
    if (slice.read.version !== version) return { kind: "retry" };
  }
  if (input.goals.kind !== "snapshot") return { kind: "retry" };
  if (input.blocks.kind !== "snapshot") return { kind: "retry" };
  if (input.parents.kind !== "snapshot") return { kind: "retry" };
  if (input.tracks.kind !== "snapshot") return { kind: "retry" };
  if (input.schedule.kind !== "snapshot") return { kind: "retry" };
  if (input.dues.kind !== "snapshot") return { kind: "retry" };
  return {
    kind: "replace",
    version,
    goals: input.goals.goals,
    blocks: input.blocks.blocks,
    parents: input.parents.parents,
    tracks: input.tracks.tracks,
    schedule: input.schedule.schedule,
    dues: input.dues.dues,
  };
}

export function parseBlocksRead(body: unknown): BlocksRead | null {
  const envelope = versionedEnvelope(body);
  if (envelope === null) return null;
  if (envelope.kind === "unmodified") return envelope;
  const blocks = parseBlockList(envelope.result);
  if (blocks === null) return null;
  return { kind: "snapshot", version: envelope.version, blocks };
}

export async function queryBlocks(
  apiOrigin: string,
  plan: string,
  version: number | null,
): Promise<BlocksQueryResult> {
  return decodeTransport(
    await postJson(apiOrigin, "/query", blocksQuery(plan, version)),
    (body) => {
      const read = parseBlocksRead(body);
      if (read === null) throw new Error("unreadable block list");
      return read;
    },
    asFailure,
  );
}

export function parseParentsRead(body: unknown): ParentsRead | null {
  const envelope = versionedEnvelope(body);
  if (envelope === null) return null;
  if (envelope.kind === "unmodified") return envelope;
  const parents = parseParentList(envelope.result);
  if (parents === null) return null;
  return { kind: "snapshot", version: envelope.version, parents };
}

export async function queryParents(
  apiOrigin: string,
  plan: string,
  version: number | null,
): Promise<ParentsQueryResult> {
  return decodeTransport(
    await postJson(apiOrigin, "/query", parentsQuery(plan, version)),
    (body) => {
      const read = parseParentsRead(body);
      if (read === null) throw new Error("unreadable parent list");
      return read;
    },
    asFailure,
  );
}

export function parseTrackList(value: unknown): readonly WireTrackRow[] | null {
  const parsed = wireTrackListSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export function parseTracksRead(body: unknown): TracksRead | null {
  const envelope = versionedEnvelope(body);
  if (envelope === null) return null;
  if (envelope.kind === "unmodified") return envelope;
  const tracks = parseTrackList(envelope.result);
  if (tracks === null) return null;
  return { kind: "snapshot", version: envelope.version, tracks };
}

export async function queryTracks(
  apiOrigin: string,
  plan: string,
  version: number | null,
): Promise<TracksQueryResult> {
  return decodeTransport(
    await postJson(apiOrigin, "/query", tracksQuery(plan, version)),
    (body) => {
      const read = parseTracksRead(body);
      if (read === null) throw new Error("unreadable track list");
      return read;
    },
    asFailure,
  );
}

export function parseScheduleList(
  value: unknown,
): readonly SchedulePlacement[] | null {
  const parsed = schedulePlacementListSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export function parseScheduleRead(body: unknown): ScheduleRead | null {
  const envelope = versionedEnvelope(body);
  if (envelope === null) return null;
  if (envelope.kind === "unmodified") return envelope;
  const schedule = parseScheduleList(envelope.result);
  if (schedule === null) return null;
  return { kind: "snapshot", version: envelope.version, schedule };
}

export async function querySchedule(
  apiOrigin: string,
  plan: string,
  version: number | null,
): Promise<ScheduleQueryResult> {
  return decodeTransport(
    await postJson(apiOrigin, "/query", scheduleQuery(plan, version)),
    (body) => {
      const read = parseScheduleRead(body);
      if (read === null) throw new Error("unreadable schedule");
      return read;
    },
    asFailure,
  );
}

export function parseDueList(value: unknown): readonly DueRow[] | null {
  const parsed = dueRowListSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export function parseDuesRead(body: unknown): DuesRead | null {
  const envelope = versionedEnvelope(body);
  if (envelope === null) return null;
  if (envelope.kind === "unmodified") return envelope;
  const dues = parseDueList(envelope.result);
  if (dues === null) return null;
  return { kind: "snapshot", version: envelope.version, dues };
}

export async function queryDues(
  apiOrigin: string,
  plan: string,
  version: number | null,
): Promise<DuesQueryResult> {
  return decodeTransport(
    await postJson(apiOrigin, "/query", duesQuery(plan, version)),
    (body) => {
      const read = parseDuesRead(body);
      if (read === null) throw new Error("unreadable due list");
      return read;
    },
    asFailure,
  );
}

function versionedEnvelope(body: unknown):
  | { readonly kind: "unmodified"; readonly version: number }
  | {
      readonly kind: "snapshot";
      readonly version: number;
      readonly result: unknown;
    }
  | null {
  const envelope = z
    .union([
      z.strictObject({ unmodified: z.null(), version: versionSchema }),
      z.strictObject({ version: versionSchema, result: z.unknown() }),
    ])
    .safeParse(body);
  if (!envelope.success) return null;
  if ("unmodified" in envelope.data)
    return { kind: "unmodified", version: envelope.data.version };
  return {
    kind: "snapshot",
    version: envelope.data.version,
    result: envelope.data.result,
  };
}

export function goalsQuery(plan: string, version: number | null): unknown {
  return planQuery(plan, "goals", version);
}

export function blocksQuery(plan: string, version: number | null): unknown {
  return planQuery(plan, "blocks", version);
}

export function parentsQuery(plan: string, version: number | null): unknown {
  return planQuery(plan, "parents", version);
}

export function tracksQuery(plan: string, version: number | null): unknown {
  return planQuery(plan, "tracks", version);
}

export function scheduleQuery(plan: string, version: number | null): unknown {
  return planQuery(plan, "schedule", version);
}

export function duesQuery(plan: string, version: number | null): unknown {
  return planQuery(plan, "dues", version);
}

function planQuery(
  plan: string,
  query: string,
  version: number | null,
): unknown {
  const body: Record<string, unknown> = { plan, query };
  if (version !== null) body.version = version;
  return { plan: body };
}

export function setGoalBody(input: {
  readonly plan: string;
  readonly goal: string;
  readonly title: string;
  readonly description: string;
  readonly idempotencyKey: string;
  readonly version: number;
}): unknown {
  return {
    plan: {
      plan: input.plan,
      command: "setGoal",
      goal: input.goal,
      title: input.title,
      description: input.description,
      idempotencyKey: input.idempotencyKey,
      version: input.version,
    },
  };
}

export function setStateBody(input: {
  readonly plan: string;
  readonly goal: string;
  readonly state: GoalState;
  readonly idempotencyKey: string;
  readonly version: number;
}): unknown {
  return {
    plan: {
      plan: input.plan,
      command: "setState",
      goal: input.goal,
      state: input.state,
      idempotencyKey: input.idempotencyKey,
      version: input.version,
    },
  };
}

export function removeGoalBody(input: {
  readonly plan: string;
  readonly goal: string;
  readonly idempotencyKey: string;
  readonly version: number;
}): unknown {
  return {
    plan: {
      plan: input.plan,
      command: "removeGoal",
      goal: input.goal,
      idempotencyKey: input.idempotencyKey,
      version: input.version,
    },
  };
}

export function addDependencyEdgeBody(input: {
  readonly plan: string;
  readonly edge: DependencyEdge;
  readonly idempotencyKey: string;
  readonly version: number;
}): unknown {
  return {
    plan: {
      plan: input.plan,
      command: "addDependencyEdge",
      edge: dependencyEdgeSchema.parse(input.edge),
      idempotencyKey: input.idempotencyKey,
      version: input.version,
    },
  };
}

export function removeDependencyEdgeBody(input: {
  readonly plan: string;
  readonly edge: DependencyEdge;
  readonly idempotencyKey: string;
  readonly version: number;
}): unknown {
  return {
    plan: {
      plan: input.plan,
      command: "removeDependencyEdge",
      edge: dependencyEdgeSchema.parse(input.edge),
      idempotencyKey: input.idempotencyKey,
      version: input.version,
    },
  };
}

export function setParentBody(input: {
  readonly plan: string;
  readonly link: ParentLink;
  readonly idempotencyKey: string;
  readonly version: number;
}): unknown {
  const link = parentLinkSchema.parse(input.link);
  return {
    plan: {
      plan: input.plan,
      command: "setParent",
      child: link.child,
      parent: link.parent,
      idempotencyKey: input.idempotencyKey,
      version: input.version,
    },
  };
}

export function unsetParentBody(input: {
  readonly plan: string;
  readonly goal: string;
  readonly idempotencyKey: string;
  readonly version: number;
}): unknown {
  return {
    plan: {
      plan: input.plan,
      command: "unsetParent",
      goal: input.goal,
      idempotencyKey: input.idempotencyKey,
      version: input.version,
    },
  };
}

export function addTrackBody(input: {
  readonly plan: string;
  readonly track: string;
  readonly index: number;
  readonly idempotencyKey: string;
  readonly version: number;
}): unknown {
  return {
    plan: {
      plan: input.plan,
      command: "addTrack",
      track: input.track,
      index: input.index,
      idempotencyKey: input.idempotencyKey,
      version: input.version,
    },
  };
}

export function removeTrackBody(input: {
  readonly plan: string;
  readonly track: string;
  readonly idempotencyKey: string;
  readonly version: number;
}): unknown {
  return {
    plan: {
      plan: input.plan,
      command: "removeTrack",
      track: input.track,
      idempotencyKey: input.idempotencyKey,
      version: input.version,
    },
  };
}

export function moveTrackBody(input: {
  readonly plan: string;
  readonly track: string;
  readonly index: number;
  readonly idempotencyKey: string;
  readonly version: number;
}): unknown {
  return {
    plan: {
      plan: input.plan,
      command: "moveTrack",
      track: input.track,
      index: input.index,
      idempotencyKey: input.idempotencyKey,
      version: input.version,
    },
  };
}

export function addCycleBody(input: {
  readonly plan: string;
  readonly track: string;
  readonly cycle: string;
  readonly interval: CycleInterval;
  readonly idempotencyKey: string;
  readonly version: number;
}): unknown {
  return {
    plan: {
      plan: input.plan,
      command: "addCycle",
      track: input.track,
      cycle: input.cycle,
      interval: cycleIntervalSchema.parse(input.interval),
      idempotencyKey: input.idempotencyKey,
      version: input.version,
    },
  };
}

export function removeCycleBody(input: {
  readonly plan: string;
  readonly cycle: string;
  readonly idempotencyKey: string;
  readonly version: number;
}): unknown {
  return {
    plan: {
      plan: input.plan,
      command: "removeCycle",
      cycle: input.cycle,
      idempotencyKey: input.idempotencyKey,
      version: input.version,
    },
  };
}

export function setCycleIntervalBody(input: {
  readonly plan: string;
  readonly cycle: string;
  readonly interval: CycleInterval;
  readonly idempotencyKey: string;
  readonly version: number;
}): unknown {
  return {
    plan: {
      plan: input.plan,
      command: "setCycleInterval",
      cycle: input.cycle,
      interval: cycleIntervalSchema.parse(input.interval),
      idempotencyKey: input.idempotencyKey,
      version: input.version,
    },
  };
}

export function moveCycleBody(input: {
  readonly plan: string;
  readonly cycle: string;
  readonly track: string;
  readonly idempotencyKey: string;
  readonly version: number;
}): unknown {
  return {
    plan: {
      plan: input.plan,
      command: "moveCycle",
      cycle: input.cycle,
      track: input.track,
      idempotencyKey: input.idempotencyKey,
      version: input.version,
    },
  };
}

export function setScheduleBody(input: {
  readonly plan: string;
  readonly placement: SchedulePlacement;
  readonly idempotencyKey: string;
  readonly version: number;
}): unknown {
  return {
    plan: {
      plan: input.plan,
      command: "setSchedule",
      placement: schedulePlacementSchema.parse(input.placement),
      idempotencyKey: input.idempotencyKey,
      version: input.version,
    },
  };
}

export function unsetScheduleBody(input: {
  readonly plan: string;
  readonly goal: string;
  readonly idempotencyKey: string;
  readonly version: number;
}): unknown {
  return {
    plan: {
      plan: input.plan,
      command: "unsetSchedule",
      goal: input.goal,
      idempotencyKey: input.idempotencyKey,
      version: input.version,
    },
  };
}

export function setDueBody(input: {
  readonly plan: string;
  readonly goal: string;
  readonly due: WireDateTime;
  readonly idempotencyKey: string;
  readonly version: number;
}): unknown {
  return {
    plan: {
      plan: input.plan,
      command: "setDue",
      goal: input.goal,
      due: input.due,
      idempotencyKey: input.idempotencyKey,
      version: input.version,
    },
  };
}

export function unsetDueBody(input: {
  readonly plan: string;
  readonly goal: string;
  readonly idempotencyKey: string;
  readonly version: number;
}): unknown {
  return {
    plan: {
      plan: input.plan,
      command: "unsetDue",
      goal: input.goal,
      idempotencyKey: input.idempotencyKey,
      version: input.version,
    },
  };
}

export function bulkBody(input: {
  readonly plan: string;
  readonly commands: readonly BacklogMutation[];
  readonly idempotencyKey: string;
  readonly version: number;
}): unknown {
  return {
    plan: {
      plan: input.plan,
      command: "bulk",
      commands: input.commands.map(encodeMutation),
      idempotencyKey: input.idempotencyKey,
      version: input.version,
    },
  };
}

function encodeMutation(command: BacklogMutation): unknown {
  return match(command)
    .with({ kind: "setGoal" }, (setGoal) => ({
      command: "setGoal",
      goal: setGoal.goal,
      title: setGoal.title,
      description: setGoal.description,
    }))
    .with({ kind: "setState" }, (setState) => ({
      command: "setState",
      goal: setState.goal,
      state: setState.state,
    }))
    .with({ kind: "removeGoal" }, (remove) => ({
      command: "removeGoal",
      goal: remove.goal,
    }))
    .with({ kind: "addDependencyEdge" }, (add) => ({
      command: "addDependencyEdge",
      edge: dependencyEdgeSchema.parse(add.edge),
    }))
    .with({ kind: "removeDependencyEdge" }, (remove) => ({
      command: "removeDependencyEdge",
      edge: dependencyEdgeSchema.parse(remove.edge),
    }))
    .with({ kind: "setParent" }, (setParent) => {
      const link = parentLinkSchema.parse(setParent.link);
      return {
        command: "setParent",
        child: link.child,
        parent: link.parent,
      };
    })
    .with({ kind: "unsetParent" }, (unset) => ({
      command: "unsetParent",
      goal: unset.goal,
    }))
    .with({ kind: "addTrack" }, (add) => ({
      command: "addTrack",
      track: add.track,
      index: add.index,
    }))
    .with({ kind: "removeTrack" }, (remove) => ({
      command: "removeTrack",
      track: remove.track,
    }))
    .with({ kind: "moveTrack" }, (move) => ({
      command: "moveTrack",
      track: move.track,
      index: move.index,
    }))
    .with({ kind: "addCycle" }, (add) => ({
      command: "addCycle",
      track: add.track,
      cycle: add.cycle,
      interval: cycleIntervalSchema.parse(add.interval),
    }))
    .with({ kind: "removeCycle" }, (remove) => ({
      command: "removeCycle",
      cycle: remove.cycle,
    }))
    .with({ kind: "setCycleInterval" }, (setInterval) => ({
      command: "setCycleInterval",
      cycle: setInterval.cycle,
      interval: cycleIntervalSchema.parse(setInterval.interval),
    }))
    .with({ kind: "moveCycle" }, (move) => ({
      command: "moveCycle",
      cycle: move.cycle,
      track: move.track,
    }))
    .with({ kind: "setSchedule" }, (set) => ({
      command: "setSchedule",
      placement: schedulePlacementSchema.parse(set.placement),
    }))
    .with({ kind: "unsetSchedule" }, (unset) => ({
      command: "unsetSchedule",
      goal: unset.goal,
    }))
    .with({ kind: "setDue" }, (set) => ({
      command: "setDue",
      goal: set.goal,
      due: set.due,
    }))
    .with({ kind: "unsetDue" }, (unset) => ({
      command: "unsetDue",
      goal: unset.goal,
    }))
    .with({ kind: "bulk" }, () => {
      throw new Error("nested bulk is not allowed");
    })
    .exhaustive();
}

export function backlogBody(
  plan: string,
  command: BacklogCommand,
  version: number,
): unknown {
  return match(command)
    .with({ kind: "setGoal" }, (setGoal) =>
      setGoalBody({
        plan,
        goal: setGoal.goal,
        title: setGoal.title,
        description: setGoal.description,
        idempotencyKey: setGoal.idempotencyKey,
        version,
      }),
    )
    .with({ kind: "setState" }, (setState) =>
      setStateBody({
        plan,
        goal: setState.goal,
        state: setState.state,
        idempotencyKey: setState.idempotencyKey,
        version,
      }),
    )
    .with({ kind: "removeGoal" }, (remove) =>
      removeGoalBody({
        plan,
        goal: remove.goal,
        idempotencyKey: remove.idempotencyKey,
        version,
      }),
    )
    .with({ kind: "addDependencyEdge" }, (add) =>
      addDependencyEdgeBody({
        plan,
        edge: add.edge,
        idempotencyKey: add.idempotencyKey,
        version,
      }),
    )
    .with({ kind: "removeDependencyEdge" }, (remove) =>
      removeDependencyEdgeBody({
        plan,
        edge: remove.edge,
        idempotencyKey: remove.idempotencyKey,
        version,
      }),
    )
    .with({ kind: "setParent" }, (setParent) =>
      setParentBody({
        plan,
        link: setParent.link,
        idempotencyKey: setParent.idempotencyKey,
        version,
      }),
    )
    .with({ kind: "unsetParent" }, (unset) =>
      unsetParentBody({
        plan,
        goal: unset.goal,
        idempotencyKey: unset.idempotencyKey,
        version,
      }),
    )
    .with({ kind: "addTrack" }, (add) =>
      addTrackBody({
        plan,
        track: add.track,
        index: add.index,
        idempotencyKey: add.idempotencyKey,
        version,
      }),
    )
    .with({ kind: "removeTrack" }, (remove) =>
      removeTrackBody({
        plan,
        track: remove.track,
        idempotencyKey: remove.idempotencyKey,
        version,
      }),
    )
    .with({ kind: "moveTrack" }, (move) =>
      moveTrackBody({
        plan,
        track: move.track,
        index: move.index,
        idempotencyKey: move.idempotencyKey,
        version,
      }),
    )
    .with({ kind: "addCycle" }, (add) =>
      addCycleBody({
        plan,
        track: add.track,
        cycle: add.cycle,
        interval: add.interval,
        idempotencyKey: add.idempotencyKey,
        version,
      }),
    )
    .with({ kind: "removeCycle" }, (remove) =>
      removeCycleBody({
        plan,
        cycle: remove.cycle,
        idempotencyKey: remove.idempotencyKey,
        version,
      }),
    )
    .with({ kind: "setCycleInterval" }, (setInterval) =>
      setCycleIntervalBody({
        plan,
        cycle: setInterval.cycle,
        interval: setInterval.interval,
        idempotencyKey: setInterval.idempotencyKey,
        version,
      }),
    )
    .with({ kind: "moveCycle" }, (move) =>
      moveCycleBody({
        plan,
        cycle: move.cycle,
        track: move.track,
        idempotencyKey: move.idempotencyKey,
        version,
      }),
    )
    .with({ kind: "setSchedule" }, (set) =>
      setScheduleBody({
        plan,
        placement: set.placement,
        idempotencyKey: set.idempotencyKey,
        version,
      }),
    )
    .with({ kind: "unsetSchedule" }, (unset) =>
      unsetScheduleBody({
        plan,
        goal: unset.goal,
        idempotencyKey: unset.idempotencyKey,
        version,
      }),
    )
    .with({ kind: "setDue" }, (set) =>
      setDueBody({
        plan,
        goal: set.goal,
        due: set.due,
        idempotencyKey: set.idempotencyKey,
        version,
      }),
    )
    .with({ kind: "unsetDue" }, (unset) =>
      unsetDueBody({
        plan,
        goal: unset.goal,
        idempotencyKey: unset.idempotencyKey,
        version,
      }),
    )
    .with({ kind: "bulk" }, (bulk) =>
      bulkBody({
        plan,
        commands: bulk.commands,
        idempotencyKey: bulk.idempotencyKey,
        version,
      }),
    )
    .exhaustive();
}

export type { BacklogMutation } from "../domain/backlog.ts";
export { puntMutations } from "../domain/backlog.ts";
export { mergeGoalRecords };
