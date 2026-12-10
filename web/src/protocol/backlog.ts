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
import {
  type ParentLink,
  parentLinkListSchema,
  parentLinkSchema,
} from "../domain/parents.ts";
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
  readonly pending: readonly BacklogCommand[];
}

export function emptyBacklog(): BacklogSync {
  const state = emptyBacklogState();
  return {
    version: state.version,
    goals: state.goals,
    blocks: state.blocks,
    parents: state.parents,
    pending: [],
  };
}

export function backlogState(sync: BacklogSync): Backlog {
  return {
    version: sync.version,
    goals: sync.goals,
    blocks: sync.blocks,
    parents: sync.parents,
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
    .exhaustive();
}

export function applyBacklogCommand(
  data: {
    readonly goals: ReadonlyMap<string, GoalRecord>;
    readonly blocks: readonly DependencyEdge[];
    readonly parents: readonly ParentLink[];
  },
  command: BacklogCommand,
): {
  readonly goals: ReadonlyMap<string, GoalRecord>;
  readonly blocks: readonly DependencyEdge[];
  readonly parents: readonly ParentLink[];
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
  return applyBacklogCommand({ goals, blocks: [], parents: [] }, command).goals;
}

export function applyDependencyCommand(
  dependencies: readonly DependencyEdge[],
  command: DependencyCommand,
): readonly DependencyEdge[] {
  return applyBacklogCommand(
    { goals: new Map(), blocks: dependencies, parents: [] },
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
    { goals: new Map(), blocks, parents },
    command,
  );
  return { parents: next.parents, blocks: next.blocks };
}

export function overlayGoals(
  goals: ReadonlyMap<string, GoalRecord>,
  blocks: readonly DependencyEdge[],
  parents: readonly ParentLink[],
  pending: readonly BacklogCommand[],
): ReadonlyMap<string, GoalRecord> {
  let data = { goals, blocks, parents };
  for (const command of pending) data = applyBacklogCommand(data, command);
  return data.goals;
}

export function visibleBlocks(sync: BacklogSync): readonly DependencyEdge[] {
  let data = {
    goals: sync.goals,
    blocks: sync.blocks,
    parents: sync.parents,
  };
  for (const command of sync.pending) data = applyBacklogCommand(data, command);
  return data.blocks;
}

export function visibleParents(sync: BacklogSync): readonly ParentLink[] {
  let data = {
    goals: sync.goals,
    blocks: sync.blocks,
    parents: sync.parents,
  };
  for (const command of sync.pending) data = applyBacklogCommand(data, command);
  return data.parents;
}

export function dropPendingHead(sync: BacklogSync): BacklogSync {
  return {
    version: sync.version,
    goals: sync.goals,
    blocks: sync.blocks,
    parents: sync.parents,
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
      pending: sync.pending,
    };
  const next = applyBacklogCommand(
    {
      goals: sync.goals,
      blocks: sync.blocks,
      parents: sync.parents,
    },
    command,
  );
  return {
    version,
    goals: next.goals,
    blocks: next.blocks,
    parents: next.parents,
    pending: sync.pending.slice(1),
  };
}

export function replaceBacklog(
  sync: BacklogSync,
  version: number,
  goals: ReadonlyMap<string, GoalRecord>,
  blocks: readonly DependencyEdge[],
  parents: readonly ParentLink[],
): BacklogSync {
  const next = replaceBacklogState(
    {
      version: sync.version,
      goals: sync.goals,
      blocks: sync.blocks,
      parents: sync.parents,
    },
    version,
    goals,
    blocks,
    parents,
  );
  return {
    version: next.version,
    goals: next.goals,
    blocks: next.blocks,
    parents: next.parents,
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

export type BacklogTripleDecision =
  | { readonly kind: "keep"; readonly version: number }
  | {
      readonly kind: "replace";
      readonly version: number;
      readonly goals: readonly WireGoal[];
      readonly blocks: readonly DependencyEdge[];
      readonly parents: readonly ParentLink[];
    }
  | { readonly kind: "retry" }
  | { readonly kind: "fail"; readonly notice: string };

const backlogDesyncNotice =
  "The server confirmed a backlog this tab does not have.";
const blocksDesyncNotice =
  "The server confirmed a block list this tab does not have.";
const parentsDesyncNotice =
  "The server confirmed a parent list this tab does not have.";

/**
 * Combine goals, blocks, and parents reads that share one plan sequence.
 * Matching snapshots replace local state. Matching unmodified keeps it.
 * Mixed shapes or disagreeing versions ask the caller to refetch without a version.
 */
export function decideBacklogTriple(input: {
  readonly localVersion: number;
  readonly goals: GoalsRead;
  readonly blocks: BlocksRead;
  readonly parents: ParentsRead;
}): BacklogTripleDecision {
  if (input.goals.kind === "unmodified") {
    if (input.goals.version !== input.localVersion)
      return { kind: "fail", notice: backlogDesyncNotice };
    if (
      input.blocks.kind === "unmodified" &&
      input.parents.kind === "unmodified"
    ) {
      if (input.blocks.version !== input.localVersion)
        return { kind: "fail", notice: blocksDesyncNotice };
      if (input.parents.version !== input.localVersion)
        return { kind: "fail", notice: parentsDesyncNotice };
      return { kind: "keep", version: input.localVersion };
    }
    return { kind: "retry" };
  }

  if (input.blocks.kind === "unmodified") return { kind: "retry" };
  if (input.parents.kind === "unmodified") return { kind: "retry" };
  if (input.blocks.version !== input.goals.version) return { kind: "retry" };
  if (input.parents.version !== input.goals.version) return { kind: "retry" };
  return {
    kind: "replace",
    version: input.goals.version,
    goals: input.goals.goals,
    blocks: input.blocks.blocks,
    parents: input.parents.parents,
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

export function parseParentsRead(body: unknown): ParentsRead | null {
  const envelope = z
    .union([
      z.strictObject({ unmodified: z.null(), version: versionSchema }),
      z.strictObject({ version: versionSchema, result: z.unknown() }),
    ])
    .safeParse(body);
  if (!envelope.success) return null;
  if ("unmodified" in envelope.data)
    return { kind: "unmodified", version: envelope.data.version };
  const parents = parseParentList(envelope.data.result);
  if (parents === null) return null;
  return { kind: "snapshot", version: envelope.data.version, parents };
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

export function goalsQuery(plan: string, version: number | null): unknown {
  const body: Record<string, unknown> = { plan, query: "goals" };
  if (version !== null) body.version = version;
  return { plan: body };
}

export function blocksQuery(plan: string, version: number | null): unknown {
  const body: Record<string, unknown> = { plan, query: "blocks" };
  if (version !== null) body.version = version;
  return { plan: body };
}

export function parentsQuery(plan: string, version: number | null): unknown {
  const body: Record<string, unknown> = { plan, query: "parents" };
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
    .exhaustive();
}

export { mergeGoalRecords };
