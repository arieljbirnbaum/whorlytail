import {
  confirmCreate,
  confirmRename,
  type PlanRecord,
  planListSchema,
  recordFromCreate,
  samePlan,
} from "../domain/plans.ts";
import {
  emptyPlansState,
  hasConfirmedPlan,
  type Plans,
  replacePlansState,
} from "../model/plans.ts";
import { postJson } from "../transport.ts";
import {
  parseVersioned,
  parseWriteAccepted,
  type WriteRpcResult,
} from "./account.ts";
import type { Failure } from "./failure.ts";
import { asFailure, type CallResult, decodeTransport } from "./result.ts";

export interface CreatePlanCommand {
  readonly kind: "createPlan";
  readonly idempotencyKey: string;
  readonly plan: string;
  readonly name: string;
  readonly createdAt: string;
  readonly effectiveTimeZone: string;
}

export interface RenamePlanCommand {
  readonly kind: "renamePlan";
  readonly idempotencyKey: string;
  readonly plan: string;
  readonly name: string;
}

export type PlanCommand = CreatePlanCommand | RenamePlanCommand;

export interface PlanSync {
  readonly version: number;
  readonly plans: readonly PlanRecord[];
  readonly pending: readonly PlanCommand[];
}

export function emptyPlans(): PlanSync {
  const state = emptyPlansState();
  return { version: state.version, plans: state.plans, pending: [] };
}

export function visiblePlans(sync: PlanSync): readonly PlanRecord[] {
  const byId = new Map<string, PlanRecord>();
  for (const plan of sync.plans) byId.set(plan.plan, plan);
  for (const command of sync.pending) {
    if (command.kind === "renamePlan") {
      const existing = byId.get(command.plan);
      if (existing === undefined) continue;
      if (existing.name === command.name) continue;
      byId.set(command.plan, {
        plan: existing.plan,
        name: command.name,
        createdAt: existing.createdAt,
        timeZone: existing.timeZone,
        effectiveTimeZone: existing.effectiveTimeZone,
      });
      continue;
    }
    const record = recordFromCreate(command, byId.get(command.plan));
    const existing = byId.get(command.plan);
    if (existing !== undefined && samePlan(existing, record)) continue;
    byId.set(command.plan, record);
  }
  return [...byId.values()];
}

export function dropPlanHead(sync: PlanSync): PlanSync {
  return {
    version: sync.version,
    plans: sync.plans,
    pending: sync.pending.slice(1),
  };
}

export function takePlan(sync: PlanSync, version: number): PlanSync {
  const command = sync.pending[0];
  if (command === undefined)
    return { version, plans: sync.plans, pending: sync.pending };
  const plans =
    command.kind === "renamePlan"
      ? confirmRename(sync.plans, command.plan, command.name)
      : confirmCreate(sync.plans, command);
  return {
    version,
    plans,
    pending: sync.pending.slice(1),
  };
}

export function replacePlans(
  sync: PlanSync,
  version: number,
  plans: readonly PlanRecord[],
): PlanSync {
  const next = replacePlansState(
    { version: sync.version, plans: sync.plans },
    version,
    plans,
  );
  return { version: next.version, plans: next.plans, pending: sync.pending };
}

export function plansState(sync: PlanSync): Plans {
  return { version: sync.version, plans: sync.plans };
}

export { confirmCreate, hasConfirmedPlan };

export type PlansRead =
  | { readonly kind: "unmodified"; readonly version: number }
  | {
      readonly kind: "snapshot";
      readonly version: number;
      readonly plans: readonly PlanRecord[];
    };

export type PlansQueryFailure = Failure;
export type PlansQueryResult = CallResult<PlansRead, PlansQueryFailure>;

export function parsePlanList(value: unknown): readonly PlanRecord[] {
  return planListSchema.parse(value);
}

export function parsePlansRead(body: unknown): PlansRead {
  const read = parseVersioned(body);
  if (read.kind === "unmodified")
    return { kind: "unmodified", version: read.version };
  return {
    kind: "snapshot",
    version: read.version,
    plans: parsePlanList(read.result),
  };
}

export function listPlansQuery(version: number | null): unknown {
  const plans: Record<string, unknown> = { query: "listPlans" };
  if (version !== null) plans.version = version;
  return { plans };
}

export function createPlanBody(input: {
  readonly plan: string;
  readonly name: string;
  readonly idempotencyKey: string;
  readonly version: number;
}): unknown {
  return {
    plans: {
      command: "createPlan",
      plan: input.plan,
      name: input.name,
      idempotencyKey: input.idempotencyKey,
      version: input.version,
    },
  };
}

export function renamePlanBody(input: {
  readonly plan: string;
  readonly name: string;
  readonly idempotencyKey: string;
  readonly version: number;
}): unknown {
  return {
    plans: {
      command: "renamePlan",
      plan: input.plan,
      name: input.name,
      idempotencyKey: input.idempotencyKey,
      version: input.version,
    },
  };
}

export async function queryPlans(
  apiOrigin: string,
  version: number | null,
): Promise<PlansQueryResult> {
  return decodeTransport(
    await postJson(apiOrigin, "/query", listPlansQuery(version)),
    parsePlansRead,
    asFailure,
  );
}

export async function createPlanRpc(
  apiOrigin: string,
  input: {
    readonly plan: string;
    readonly name: string;
    readonly idempotencyKey: string;
    readonly version: number;
  },
): Promise<WriteRpcResult> {
  return decodeTransport(
    await postJson(apiOrigin, "/rpc", createPlanBody(input)),
    parseWriteAccepted,
    asFailure,
  );
}

export async function renamePlanRpc(
  apiOrigin: string,
  input: {
    readonly plan: string;
    readonly name: string;
    readonly idempotencyKey: string;
    readonly version: number;
  },
): Promise<WriteRpcResult> {
  return decodeTransport(
    await postJson(apiOrigin, "/rpc", renamePlanBody(input)),
    parseWriteAccepted,
    asFailure,
  );
}
