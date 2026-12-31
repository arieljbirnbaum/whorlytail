import { match } from "ts-pattern";
import { z } from "zod";
import type { PlanTables } from "../domain/planTables.ts";
import { type Rows, withoutRow, withRow } from "../domain/rows.ts";
import {
  BacklogCommand,
  CycleInterval,
  CycleReview,
  DependencyEdge,
  DueRow,
  Goal,
  GoalOutcome,
  ParentEdge,
  PlanCommand,
  PlanListing,
  SchedulePlacement,
  TrackScaleRow,
} from "../protocol/schema.generated.ts";

const planTablesSchema: z.ZodType<PlanTables> = z.strictObject({
  goals: z.record(z.string(), Goal),
  blocks: z.record(z.string(), DependencyEdge),
  parents: z.record(z.string(), ParentEdge),
  trackOrder: z.array(z.string()),
  cycles: z.record(
    z.string(),
    z.strictObject({
      cycle: z.string(),
      interval: CycleInterval,
      track: z.string(),
    }),
  ),
  schedule: z.record(z.string(), SchedulePlacement),
  dues: z.record(z.string(), DueRow),
  cycleReviews: z.record(z.string(), CycleReview),
  goalOutcomes: z.record(z.string(), GoalOutcome),
  trackScales: z.record(z.string(), TrackScaleRow),
});

export const accountRecordSchema = z.strictObject({
  username: z.string(),
  timeZone: z.string(),
  planList: z.union([
    z.null(),
    z.strictObject({
      version: z.int(),
      plans: z.record(z.string(), PlanListing),
    }),
  ]),
  lastSyncedAtMs: z.union([z.null(), z.number()]),
});

/** The last state of a plan that the server confirmed. */
export const planRecordSchema = z.strictObject({
  plan: z.string(),
  version: z.int(),
  tables: planTablesSchema,
});

const workspaceChangeSchema = z.discriminatedUnion("scope", [
  z.strictObject({ scope: z.literal("plans"), command: PlanCommand }),
  z.strictObject({
    scope: z.literal("plan"),
    plan: z.string(),
    command: BacklogCommand,
  }),
]);

export const outboxEntrySchema = z.strictObject({
  idempotencyKey: z.string(),
  sequence: z.int(),
  enqueuedAtMs: z.number(),
  change: workspaceChangeSchema,
});

const rowReferenceSchema = z.strictObject({
  table: z.string(),
  id: z.string(),
});

export const parkedConflictSchema = z.strictObject({
  id: z.string(),
  parkedAtMs: z.number(),
  changes: z.array(workspaceChangeSchema),
  rows: z.array(rowReferenceSchema),
});

export type AccountRecord = Readonly<z.infer<typeof accountRecordSchema>>;
export type PlanRecord = Readonly<z.infer<typeof planRecordSchema>>;
export type WorkspaceChange = Readonly<z.infer<typeof workspaceChangeSchema>>;
export type OutboxEntry = Readonly<z.infer<typeof outboxEntrySchema>>;
export type RowReference = Readonly<z.infer<typeof rowReferenceSchema>>;
export type ParkedConflict = Readonly<z.infer<typeof parkedConflictSchema>>;

/** Everything stored on this device for the active account. */
export type Replica = {
  readonly account: AccountRecord | null;
  readonly plans: Rows<PlanRecord>;
  readonly outbox: readonly OutboxEntry[];
  readonly conflicts: readonly ParkedConflict[];
  /** Edits kept in storage that this version of the client cannot read. */
  readonly unreadableEditCount: number;
};

export const EMPTY_REPLICA: Replica = {
  account: null,
  plans: {},
  outbox: [],
  conflicts: [],
  unreadableEditCount: 0,
};

/** The edits that deleting the replica would lose. */
export function unsentEditCount(replica: Replica): number {
  return (
    replica.outbox.length +
    replica.conflicts.length +
    replica.unreadableEditCount
  );
}

export type ReplicaChange =
  | { readonly kind: "putAccount"; readonly account: AccountRecord }
  | { readonly kind: "putPlan"; readonly record: PlanRecord }
  | { readonly kind: "deletePlan"; readonly plan: string }
  | { readonly kind: "enqueue"; readonly entry: OutboxEntry }
  | { readonly kind: "dequeue"; readonly idempotencyKey: string }
  | { readonly kind: "park"; readonly conflict: ParkedConflict }
  | { readonly kind: "unpark"; readonly id: string };

export function applyReplicaChange(
  replica: Replica,
  change: ReplicaChange,
): Replica {
  return match(change)
    .returnType<Replica>()
    .with({ kind: "putAccount" }, ({ account }) => ({ ...replica, account }))
    .with({ kind: "putPlan" }, ({ record }) => ({
      ...replica,
      plans: withRow(replica.plans, record.plan, record),
    }))
    .with({ kind: "deletePlan" }, ({ plan }) => ({
      ...replica,
      plans: withoutRow(replica.plans, plan),
    }))
    .with({ kind: "enqueue" }, ({ entry }) => ({
      ...replica,
      outbox: [...replica.outbox, entry],
    }))
    .with({ kind: "dequeue" }, ({ idempotencyKey }) => ({
      ...replica,
      outbox: replica.outbox.filter(
        (entry) => entry.idempotencyKey !== idempotencyKey,
      ),
    }))
    .with({ kind: "park" }, ({ conflict }) => ({
      ...replica,
      conflicts: [...replica.conflicts, conflict],
    }))
    .with({ kind: "unpark" }, ({ id }) => ({
      ...replica,
      conflicts: replica.conflicts.filter((conflict) => conflict.id !== id),
    }))
    .exhaustive();
}

export function nextSequence(replica: Replica): number {
  return (replica.outbox.at(-1)?.sequence ?? 0) + 1;
}
