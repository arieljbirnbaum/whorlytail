import { match } from "ts-pattern";
import { z } from "zod";
import {
  applyBacklogMutation,
  type BacklogMutation,
} from "../domain/backlog.ts";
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
    };

export type DependencyCommand = Extract<
  BacklogCommand,
  { kind: "addDependencyEdge" | "removeDependencyEdge" }
>;

export interface BacklogSync {
  readonly version: number;
  readonly goals: ReadonlyMap<string, GoalRecord>;
  readonly blocks: readonly DependencyEdge[];
  readonly pending: readonly BacklogCommand[];
}

export function emptyBacklog(): BacklogSync {
  const state = emptyBacklogState();
  return {
    version: state.version,
    goals: state.goals,
    blocks: state.blocks,
    pending: [],
  };
}

export function backlogState(sync: BacklogSync): Backlog {
  return {
    version: sync.version,
    goals: sync.goals,
    blocks: sync.blocks,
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
    .exhaustive();
}

export function applyBacklogCommand(
  data: {
    readonly goals: ReadonlyMap<string, GoalRecord>;
    readonly blocks: readonly DependencyEdge[];
  },
  command: BacklogCommand,
): {
  readonly goals: ReadonlyMap<string, GoalRecord>;
  readonly blocks: readonly DependencyEdge[];
} {
  return applyBacklogMutation(data, mutationOf(command));
}

/** Goal-map-only apply for callers that ignore blocks. */
export function applyGoalCommand(
  goals: ReadonlyMap<string, GoalRecord>,
  command: Extract<
    BacklogCommand,
    { kind: "setGoal" | "setState" | "removeGoal" }
  >,
): ReadonlyMap<string, GoalRecord> {
  return applyBacklogCommand({ goals, blocks: [] }, command).goals;
}

export function applyDependencyCommand(
  dependencies: readonly DependencyEdge[],
  command: DependencyCommand,
): readonly DependencyEdge[] {
  return applyBacklogCommand(
    { goals: new Map(), blocks: dependencies },
    command,
  ).blocks;
}

export function overlayGoals(
  goals: ReadonlyMap<string, GoalRecord>,
  blocks: readonly DependencyEdge[],
  pending: readonly BacklogCommand[],
): ReadonlyMap<string, GoalRecord> {
  let data = { goals, blocks };
  for (const command of pending) data = applyBacklogCommand(data, command);
  return data.goals;
}

export function visibleBlocks(sync: BacklogSync): readonly DependencyEdge[] {
  let data = { goals: sync.goals, blocks: sync.blocks };
  for (const command of sync.pending) data = applyBacklogCommand(data, command);
  return data.blocks;
}

export function dropPendingHead(sync: BacklogSync): BacklogSync {
  return {
    version: sync.version,
    goals: sync.goals,
    blocks: sync.blocks,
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
      pending: sync.pending,
    };
  const next = applyBacklogCommand(
    { goals: sync.goals, blocks: sync.blocks },
    command,
  );
  return {
    version,
    goals: next.goals,
    blocks: next.blocks,
    pending: sync.pending.slice(1),
  };
}

export function replaceBacklog(
  sync: BacklogSync,
  version: number,
  goals: ReadonlyMap<string, GoalRecord>,
  blocks: readonly DependencyEdge[],
): BacklogSync {
  const next = replaceBacklogState(
    { version: sync.version, goals: sync.goals, blocks: sync.blocks },
    version,
    goals,
    blocks,
  );
  return {
    version: next.version,
    goals: next.goals,
    blocks: next.blocks,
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

export type BacklogPairDecision =
  | { readonly kind: "keep"; readonly version: number }
  | {
      readonly kind: "replace";
      readonly version: number;
      readonly goals: readonly WireGoal[];
      readonly blocks: readonly DependencyEdge[];
    }
  | { readonly kind: "retry" }
  | { readonly kind: "fail"; readonly notice: string };

const backlogDesyncNotice =
  "The server confirmed a backlog this tab does not have.";
const blocksDesyncNotice =
  "The server confirmed a block list this tab does not have.";

/**
 * Combine a goals read with the following blocks read.
 * Matching snapshots replace local state. Matching unmodified keeps it.
 * Mixed shapes or disagreeing versions ask the caller to refetch without a version.
 */
export function decideBacklogPair(input: {
  readonly localVersion: number;
  readonly goals: GoalsRead;
  readonly blocks: BlocksRead;
}): BacklogPairDecision {
  if (input.goals.kind === "unmodified") {
    if (input.goals.version !== input.localVersion)
      return { kind: "fail", notice: backlogDesyncNotice };
    if (input.blocks.kind === "unmodified") {
      if (input.blocks.version !== input.localVersion)
        return { kind: "fail", notice: blocksDesyncNotice };
      return { kind: "keep", version: input.localVersion };
    }
    return { kind: "retry" };
  }

  if (input.blocks.kind === "unmodified") return { kind: "retry" };
  if (input.blocks.version !== input.goals.version) return { kind: "retry" };
  return {
    kind: "replace",
    version: input.goals.version,
    goals: input.goals.goals,
    blocks: input.blocks.blocks,
  };
}

export function parseBlocksRead(body: unknown): BlocksRead | null {
  const envelope = z
    .union([
      z.strictObject({ unmodified: z.null(), version: versionSchema }),
      z.strictObject({ version: versionSchema, result: z.unknown() }),
    ])
    .safeParse(body);
  if (!envelope.success) return null;
  if ("unmodified" in envelope.data)
    return { kind: "unmodified", version: envelope.data.version };
  const blocks = parseBlockList(envelope.data.result);
  if (blocks === null) return null;
  return { kind: "snapshot", version: envelope.data.version, blocks };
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

export function goalsQuery(plan: string, version: number | null): unknown {
  const backlog: Record<string, unknown> = { plan, query: "goals" };
  if (version !== null) backlog.version = version;
  return { backlog };
}

export function blocksQuery(plan: string, version: number | null): unknown {
  const backlog: Record<string, unknown> = { plan, query: "blocks" };
  if (version !== null) backlog.version = version;
  return { backlog };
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
    backlog: {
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
    backlog: {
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
    backlog: {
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
    backlog: {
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
    backlog: {
      plan: input.plan,
      command: "removeDependencyEdge",
      edge: dependencyEdgeSchema.parse(input.edge),
      idempotencyKey: input.idempotencyKey,
      version: input.version,
    },
  };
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
    .exhaustive();
}

export { mergeGoalRecords };
