import { match } from "ts-pattern";
import { z } from "zod";
import type { BacklogMutation } from "../domain/backlog.ts";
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
import { mergeGoalRecords } from "../model/backlog.ts";
import {
  applyBacklogCommand,
  applyDependencyCommand,
  applyGoalCommand,
  applyParentCommand,
  type BacklogCommand,
  type BacklogSync,
  backlogState,
  type DependencyCommand,
  dropPendingHead,
  emptyBacklog,
  mutationFromCommand,
  overlayGoals,
  type ParentCommand,
  replaceBacklog,
  takeBacklog,
  visibleBlocks,
  visibleDues,
  visibleParents,
  visibleSchedule,
  visibleTracks,
} from "../sync/backlog.ts";
import { postJson } from "../transport.ts";
import {
  parseVersioned,
  parseWriteAccepted,
  type WriteRpcResult,
} from "./account.ts";
import type { Failure } from "./failure.ts";
import { asFailure, type CallResult, decodeTransport } from "./result.ts";

export type { BacklogCommand, BacklogSync, DependencyCommand, ParentCommand };
export {
  applyBacklogCommand,
  applyDependencyCommand,
  applyGoalCommand,
  applyParentCommand,
  backlogState,
  dropPendingHead,
  emptyBacklog,
  overlayGoals,
  replaceBacklog,
  takeBacklog,
  visibleBlocks,
  visibleDues,
  visibleParents,
  visibleSchedule,
  visibleTracks,
};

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

async function queryPlanSlice<TRead>(
  apiOrigin: string,
  plan: string,
  version: number | null,
  query: string,
  parse: (body: unknown) => TRead,
): Promise<CallResult<TRead, Failure>> {
  return decodeTransport(
    await postJson(apiOrigin, "/query", planQuery(plan, query, version)),
    parse,
    asFailure,
  );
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
  return queryPlanSlice(apiOrigin, plan, version, "goals", parseGoalsRead);
}

export async function backlogRpc(
  apiOrigin: string,
  plan: string,
  command: BacklogCommand,
  version: number,
): Promise<WriteRpcResult> {
  return decodeTransport(
    await postJson(
      apiOrigin,
      "/rpc",
      encodeCommand({ plan, command, version }),
    ),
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
  return queryPlanSlice(apiOrigin, plan, version, "blocks", (body) => {
    const read = parseBlocksRead(body);
    if (read === null) throw new Error("unreadable block list");
    return read;
  });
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
  return queryPlanSlice(apiOrigin, plan, version, "parents", (body) => {
    const read = parseParentsRead(body);
    if (read === null) throw new Error("unreadable parent list");
    return read;
  });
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
  return queryPlanSlice(apiOrigin, plan, version, "tracks", (body) => {
    const read = parseTracksRead(body);
    if (read === null) throw new Error("unreadable track list");
    return read;
  });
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
  return queryPlanSlice(apiOrigin, plan, version, "schedule", (body) => {
    const read = parseScheduleRead(body);
    if (read === null) throw new Error("unreadable schedule");
    return read;
  });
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
  return queryPlanSlice(apiOrigin, plan, version, "dues", (body) => {
    const read = parseDuesRead(body);
    if (read === null) throw new Error("unreadable due list");
    return read;
  });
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

function encodeCommandFields(
  command: BacklogMutation,
): Record<string, unknown> {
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

export function encodeCommand(input: {
  readonly plan: string;
  readonly command: BacklogCommand;
  readonly version: number;
}): unknown {
  const mutation = mutationFromCommand(input.command);
  const fields =
    mutation.kind === "bulk"
      ? {
          command: "bulk",
          commands: mutation.commands.map(encodeCommandFields),
        }
      : encodeCommandFields(mutation);
  return {
    plan: {
      plan: input.plan,
      ...fields,
      idempotencyKey: input.command.idempotencyKey,
      version: input.version,
    },
  };
}

export function backlogBody(
  plan: string,
  command: BacklogCommand,
  version: number,
): unknown {
  return encodeCommand({ plan, command, version });
}

export function setGoalBody(input: {
  readonly plan: string;
  readonly goal: string;
  readonly title: string;
  readonly description: string;
  readonly idempotencyKey: string;
  readonly version: number;
}): unknown {
  return encodeCommand({
    plan: input.plan,
    command: {
      kind: "setGoal",
      goal: input.goal,
      title: input.title,
      description: input.description,
      idempotencyKey: input.idempotencyKey,
    },
    version: input.version,
  });
}

export function setStateBody(input: {
  readonly plan: string;
  readonly goal: string;
  readonly state: GoalState;
  readonly idempotencyKey: string;
  readonly version: number;
}): unknown {
  return encodeCommand({
    plan: input.plan,
    command: {
      kind: "setState",
      goal: input.goal,
      state: input.state,
      idempotencyKey: input.idempotencyKey,
    },
    version: input.version,
  });
}

export function removeGoalBody(input: {
  readonly plan: string;
  readonly goal: string;
  readonly idempotencyKey: string;
  readonly version: number;
}): unknown {
  return encodeCommand({
    plan: input.plan,
    command: {
      kind: "removeGoal",
      goal: input.goal,
      idempotencyKey: input.idempotencyKey,
    },
    version: input.version,
  });
}

export function addDependencyEdgeBody(input: {
  readonly plan: string;
  readonly edge: DependencyEdge;
  readonly idempotencyKey: string;
  readonly version: number;
}): unknown {
  return encodeCommand({
    plan: input.plan,
    command: {
      kind: "addDependencyEdge",
      edge: input.edge,
      idempotencyKey: input.idempotencyKey,
    },
    version: input.version,
  });
}

export function removeDependencyEdgeBody(input: {
  readonly plan: string;
  readonly edge: DependencyEdge;
  readonly idempotencyKey: string;
  readonly version: number;
}): unknown {
  return encodeCommand({
    plan: input.plan,
    command: {
      kind: "removeDependencyEdge",
      edge: input.edge,
      idempotencyKey: input.idempotencyKey,
    },
    version: input.version,
  });
}

export function setParentBody(input: {
  readonly plan: string;
  readonly link: ParentLink;
  readonly idempotencyKey: string;
  readonly version: number;
}): unknown {
  return encodeCommand({
    plan: input.plan,
    command: {
      kind: "setParent",
      link: input.link,
      idempotencyKey: input.idempotencyKey,
    },
    version: input.version,
  });
}

export function unsetParentBody(input: {
  readonly plan: string;
  readonly goal: string;
  readonly idempotencyKey: string;
  readonly version: number;
}): unknown {
  return encodeCommand({
    plan: input.plan,
    command: {
      kind: "unsetParent",
      goal: input.goal,
      idempotencyKey: input.idempotencyKey,
    },
    version: input.version,
  });
}

export function addTrackBody(input: {
  readonly plan: string;
  readonly track: string;
  readonly index: number;
  readonly idempotencyKey: string;
  readonly version: number;
}): unknown {
  return encodeCommand({
    plan: input.plan,
    command: {
      kind: "addTrack",
      track: input.track,
      index: input.index,
      idempotencyKey: input.idempotencyKey,
    },
    version: input.version,
  });
}

export function removeTrackBody(input: {
  readonly plan: string;
  readonly track: string;
  readonly idempotencyKey: string;
  readonly version: number;
}): unknown {
  return encodeCommand({
    plan: input.plan,
    command: {
      kind: "removeTrack",
      track: input.track,
      idempotencyKey: input.idempotencyKey,
    },
    version: input.version,
  });
}

export function moveTrackBody(input: {
  readonly plan: string;
  readonly track: string;
  readonly index: number;
  readonly idempotencyKey: string;
  readonly version: number;
}): unknown {
  return encodeCommand({
    plan: input.plan,
    command: {
      kind: "moveTrack",
      track: input.track,
      index: input.index,
      idempotencyKey: input.idempotencyKey,
    },
    version: input.version,
  });
}

export function addCycleBody(input: {
  readonly plan: string;
  readonly track: string;
  readonly cycle: string;
  readonly interval: CycleInterval;
  readonly idempotencyKey: string;
  readonly version: number;
}): unknown {
  return encodeCommand({
    plan: input.plan,
    command: {
      kind: "addCycle",
      track: input.track,
      cycle: input.cycle,
      interval: input.interval,
      idempotencyKey: input.idempotencyKey,
    },
    version: input.version,
  });
}

export function removeCycleBody(input: {
  readonly plan: string;
  readonly cycle: string;
  readonly idempotencyKey: string;
  readonly version: number;
}): unknown {
  return encodeCommand({
    plan: input.plan,
    command: {
      kind: "removeCycle",
      cycle: input.cycle,
      idempotencyKey: input.idempotencyKey,
    },
    version: input.version,
  });
}

export function setCycleIntervalBody(input: {
  readonly plan: string;
  readonly cycle: string;
  readonly interval: CycleInterval;
  readonly idempotencyKey: string;
  readonly version: number;
}): unknown {
  return encodeCommand({
    plan: input.plan,
    command: {
      kind: "setCycleInterval",
      cycle: input.cycle,
      interval: input.interval,
      idempotencyKey: input.idempotencyKey,
    },
    version: input.version,
  });
}

export function moveCycleBody(input: {
  readonly plan: string;
  readonly cycle: string;
  readonly track: string;
  readonly idempotencyKey: string;
  readonly version: number;
}): unknown {
  return encodeCommand({
    plan: input.plan,
    command: {
      kind: "moveCycle",
      cycle: input.cycle,
      track: input.track,
      idempotencyKey: input.idempotencyKey,
    },
    version: input.version,
  });
}

export function setScheduleBody(input: {
  readonly plan: string;
  readonly placement: SchedulePlacement;
  readonly idempotencyKey: string;
  readonly version: number;
}): unknown {
  return encodeCommand({
    plan: input.plan,
    command: {
      kind: "setSchedule",
      placement: input.placement,
      idempotencyKey: input.idempotencyKey,
    },
    version: input.version,
  });
}

export function unsetScheduleBody(input: {
  readonly plan: string;
  readonly goal: string;
  readonly idempotencyKey: string;
  readonly version: number;
}): unknown {
  return encodeCommand({
    plan: input.plan,
    command: {
      kind: "unsetSchedule",
      goal: input.goal,
      idempotencyKey: input.idempotencyKey,
    },
    version: input.version,
  });
}

export function setDueBody(input: {
  readonly plan: string;
  readonly goal: string;
  readonly due: WireDateTime;
  readonly idempotencyKey: string;
  readonly version: number;
}): unknown {
  return encodeCommand({
    plan: input.plan,
    command: {
      kind: "setDue",
      goal: input.goal,
      due: input.due,
      idempotencyKey: input.idempotencyKey,
    },
    version: input.version,
  });
}

export function unsetDueBody(input: {
  readonly plan: string;
  readonly goal: string;
  readonly idempotencyKey: string;
  readonly version: number;
}): unknown {
  return encodeCommand({
    plan: input.plan,
    command: {
      kind: "unsetDue",
      goal: input.goal,
      idempotencyKey: input.idempotencyKey,
    },
    version: input.version,
  });
}

export function bulkBody(input: {
  readonly plan: string;
  readonly commands: readonly BacklogMutation[];
  readonly idempotencyKey: string;
  readonly version: number;
}): unknown {
  return encodeCommand({
    plan: input.plan,
    command: {
      kind: "bulk",
      commands: input.commands,
      idempotencyKey: input.idempotencyKey,
    },
    version: input.version,
  });
}

export type { BacklogMutation } from "../domain/backlog.ts";
export { puntMutations } from "../domain/backlog.ts";
export { mergeGoalRecords };
