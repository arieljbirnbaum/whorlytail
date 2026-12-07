import {
  type PlanRecord,
  planListSchema,
  recordFromCreate,
  samePlan,
  confirmCreate,
} from "../domain/plans.ts";
import {
  emptyPlansState,
  hasConfirmedPlan,
  type Plans,
  replacePlansState,
} from "../model/plans.ts";
import { parseVersioned } from "./account.ts";

export interface CreatePlanCommand {
  readonly kind: "createPlan";
  readonly idempotencyKey: string;
  readonly plan: string;
  readonly name: string;
  readonly createdAt: string;
  readonly effectiveTimeZone: string;
}

export interface PlanSync {
  readonly version: number;
  readonly plans: readonly PlanRecord[];
  readonly pending: readonly CreatePlanCommand[];
}

export function emptyPlans(): PlanSync {
  const state = emptyPlansState();
  return { version: state.version, plans: state.plans, pending: [] };
}

export function visiblePlans(sync: PlanSync): readonly PlanRecord[] {
  const byId = new Map<string, PlanRecord>();
  for (const plan of sync.plans) byId.set(plan.plan, plan);
  for (const command of sync.pending) {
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
  return {
    version,
    plans: confirmCreate(sync.plans, command),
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

export { hasConfirmedPlan, confirmCreate };

export function parsePlanList(value: unknown): readonly PlanRecord[] {
  return planListSchema.parse(value);
}

export function parsePlansRead(body: unknown): {
  readonly version: number;
  readonly plans: readonly PlanRecord[] | null;
} {
  const read = parseVersioned(body);
  if (read.result === undefined) return { version: read.version, plans: null };
  return { version: read.version, plans: parsePlanList(read.result) };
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
