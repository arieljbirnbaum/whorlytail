import { match } from "ts-pattern";
import { z } from "zod";
import type { BacklogMutation } from "../domain/backlog.ts";
import {
  type DependencyEdge,
  dependencyEdgeListSchema,
  dependencyEdgeSchema,
} from "../domain/dependencies.ts";
import { type GoalRecord, goalStateSchema } from "../domain/goals.ts";
import {
  type ParentLink,
  parentLinkListSchema,
  parentLinkSchema,
} from "../domain/parents.ts";
import type { CycleReviewRow, GoalOutcomeRow } from "../domain/review.ts";
import {
  type DueRow,
  dueRowListSchema,
  type SchedulePlacement,
  schedulePlacementListSchema,
  schedulePlacementSchema,
} from "../domain/schedule.ts";
import {
  cycleIntervalSchema,
  type WireTrackRow,
  wireTrackListSchema,
} from "../domain/tracks.ts";
import { uniqueOn, versionSchema } from "../json.ts";
import { mergeGoalRecords } from "../model/backlog.ts";
import { postJson } from "../transport.ts";
import { parseWriteAccepted, type WriteRpcResult } from "./account.ts";
import type { Failure } from "./failure.ts";
import { asFailure, type CallResult, decodeTransport } from "./result.ts";

export function snapshotQuery(plan: string, version: number | null): unknown {
  return planQuery(plan, "snapshot", version);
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

const cycleRemarkSchema = z.strictObject({
  atMs: z.number(),
  text: z.string(),
});

const cycleReviewRowSchema = z.strictObject({
  cycle: z.string(),
  outcome: z.string(),
  remarks: z.array(cycleRemarkSchema),
  finished: z.boolean(),
});

const goalOutcomeRowSchema = z.strictObject({
  goal: z.string(),
  outcome: z.string(),
});

const planSnapshotSchema = z.strictObject({
  goals: wireGoalListSchema,
  blocks: dependencyEdgeListSchema,
  parents: parentLinkListSchema,
  tracks: wireTrackListSchema,
  schedule: schedulePlacementListSchema,
  dues: dueRowListSchema,
  cycleReviews: z.array(cycleReviewRowSchema),
  goalOutcomes: z.array(goalOutcomeRowSchema),
});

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

export async function backlogRpc(
  apiOrigin: string,
  plan: string,
  input: {
    readonly idempotencyKey: string;
    readonly mutation: BacklogMutation;
  },
  version: number,
): Promise<WriteRpcResult> {
  return decodeTransport(
    await postJson(
      apiOrigin,
      "/rpc",
      encodeCommand({
        plan,
        idempotencyKey: input.idempotencyKey,
        mutation: input.mutation,
        version,
      }),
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

export function parseParentList(value: unknown): readonly ParentLink[] | null {
  const parsed = parentLinkListSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export type PlanSnapshot = {
  readonly goals: readonly WireGoal[];
  readonly blocks: readonly DependencyEdge[];
  readonly parents: readonly ParentLink[];
  readonly tracks: readonly WireTrackRow[];
  readonly schedule: readonly SchedulePlacement[];
  readonly dues: readonly DueRow[];
  readonly cycleReviews: readonly CycleReviewRow[];
  readonly goalOutcomes: readonly GoalOutcomeRow[];
};

export type PlanSnapshotRead =
  | { readonly kind: "unmodified"; readonly version: number }
  | {
      readonly kind: "snapshot";
      readonly version: number;
      readonly snapshot: PlanSnapshot;
    };

export type PlanSnapshotQueryFailure = Failure;
export type PlanSnapshotQueryResult = CallResult<
  PlanSnapshotRead,
  PlanSnapshotQueryFailure
>;

export function parsePlanSnapshot(value: unknown): PlanSnapshot | null {
  const parsed = planSnapshotSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export function parsePlanSnapshotRead(body: unknown): PlanSnapshotRead | null {
  const envelope = versionedEnvelope(body);
  if (envelope === null) return null;
  if (envelope.kind === "unmodified") return envelope;
  const snapshot = parsePlanSnapshot(envelope.result);
  if (snapshot === null) return null;
  return { kind: "snapshot", version: envelope.version, snapshot };
}

export async function queryPlanSnapshot(
  apiOrigin: string,
  plan: string,
  version: number | null,
): Promise<PlanSnapshotQueryResult> {
  return decodeTransport(
    await postJson(apiOrigin, "/query", snapshotQuery(plan, version)),
    (body) => {
      const read = parsePlanSnapshotRead(body);
      if (read === null) throw new Error("unreadable plan snapshot");
      return read;
    },
    asFailure,
  );
}

export function parseTrackList(value: unknown): readonly WireTrackRow[] | null {
  const parsed = wireTrackListSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export function parseScheduleList(
  value: unknown,
): readonly SchedulePlacement[] | null {
  const parsed = schedulePlacementListSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export function parseDueList(value: unknown): readonly DueRow[] | null {
  const parsed = dueRowListSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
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
    .with({ kind: "setCycleOutcome" }, (set) => ({
      command: "setCycleOutcome",
      cycle: set.cycle,
      outcome: set.outcome,
    }))
    .with({ kind: "setGoalOutcome" }, (set) => ({
      command: "setGoalOutcome",
      goal: set.goal,
      outcome: set.outcome,
    }))
    .with({ kind: "appendCycleRemark" }, (append) => ({
      command: "appendCycleRemark",
      cycle: append.cycle,
      remark: {
        atMs: append.remark.atMs,
        text: append.remark.text,
      },
    }))
    .with({ kind: "popCycleRemark" }, (pop) => ({
      command: "popCycleRemark",
      cycle: pop.cycle,
    }))
    .with({ kind: "finishCycle" }, (finish) => ({
      command: "finishCycle",
      cycle: finish.cycle,
    }))
    .with({ kind: "unfinishCycle" }, (unfinish) => ({
      command: "unfinishCycle",
      cycle: unfinish.cycle,
    }))
    .with({ kind: "bulk" }, () => {
      throw new Error("nested bulk is not allowed");
    })
    .exhaustive();
}

export function encodeCommand(input: {
  readonly plan: string;
  readonly idempotencyKey: string;
  readonly mutation: BacklogMutation;
  readonly version: number;
}): unknown {
  const fields =
    input.mutation.kind === "bulk"
      ? {
          command: "bulk",
          commands: input.mutation.commands.map(encodeCommandFields),
        }
      : encodeCommandFields(input.mutation);
  return {
    plan: {
      plan: input.plan,
      ...fields,
      idempotencyKey: input.idempotencyKey,
      version: input.version,
    },
  };
}

export type { BacklogMutation } from "../domain/backlog.ts";
export { puntMutations } from "../domain/backlog.ts";
export { mergeGoalRecords };
