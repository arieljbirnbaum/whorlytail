import { z } from "zod";
import { uniqueOn } from "./json.ts";

export const planRecordSchema = z.strictObject({
  plan: z.string(),
  name: z.string(),
  createdAt: z.string(),
  timeZone: z.string().nullable(),
  effectiveTimeZone: z.string(),
});

export type PlanRecord = z.infer<typeof planRecordSchema>;

export const planListSchema = z
  .array(planRecordSchema)
  .refine(uniqueOn<PlanRecord, "plan">("plan"));

export interface CreatePlanCommand {
  readonly kind: "createPlan";
  readonly idempotencyKey: string;
  readonly plan: string;
  readonly name: string;
  readonly createdAt: string;
  readonly effectiveTimeZone: string;
}

export interface PlanModel {
  readonly version: number;
  readonly confirmed: readonly PlanRecord[];
  readonly pending: readonly CreatePlanCommand[];
}

export function samePlan(left: PlanRecord, right: PlanRecord): boolean {
  return (
    left.plan === right.plan &&
    left.name === right.name &&
    left.createdAt === right.createdAt &&
    left.timeZone === right.timeZone &&
    left.effectiveTimeZone === right.effectiveTimeZone
  );
}

export function emptyPlans(): PlanModel {
  return { version: 0, confirmed: [], pending: [] };
}

export function visiblePlans(model: PlanModel): readonly PlanRecord[] {
  const byId = new Map<string, PlanRecord>();
  for (const plan of model.confirmed) byId.set(plan.plan, plan);
  for (const command of model.pending) {
    const record = recordFromCreate(command, byId.get(command.plan));
    const existing = byId.get(command.plan);
    if (existing !== undefined && samePlan(existing, record)) continue;
    byId.set(command.plan, record);
  }
  return [...byId.values()];
}

export function hasConfirmedPlan(model: PlanModel, plan: string): boolean {
  return model.confirmed.some((entry) => entry.plan === plan);
}

export function dropPlanHead(model: PlanModel): PlanModel {
  return {
    version: model.version,
    confirmed: model.confirmed,
    pending: model.pending.slice(1),
  };
}

export function takePlan(model: PlanModel, version: number): PlanModel {
  const command = model.pending[0];
  if (command === undefined)
    return { version, confirmed: model.confirmed, pending: model.pending };
  return {
    version,
    confirmed: confirmCreate(model.confirmed, command),
    pending: model.pending.slice(1),
  };
}

export function replacePlans(
  model: PlanModel,
  version: number,
  plans: readonly PlanRecord[],
): PlanModel {
  return {
    version,
    confirmed: mergePlans(model.confirmed, plans),
    pending: model.pending,
  };
}

export function mergePlans(
  previous: readonly PlanRecord[],
  incoming: readonly PlanRecord[],
): PlanRecord[] {
  const prior = new Map(previous.map((plan) => [plan.plan, plan]));
  return incoming.map((plan) => {
    const existing = prior.get(plan.plan);
    if (existing !== undefined && samePlan(existing, plan)) return existing;
    return plan;
  });
}

export function confirmCreate(
  plans: readonly PlanRecord[],
  command: CreatePlanCommand,
): readonly PlanRecord[] {
  const existing = plans.find((plan) => plan.plan === command.plan);
  const record = recordFromCreate(command, existing);
  if (existing !== undefined && samePlan(existing, record)) return plans;
  if (existing === undefined) return [...plans, record];
  return plans.map((plan) => (plan.plan === command.plan ? record : plan));
}

function recordFromCreate(
  command: CreatePlanCommand,
  existing: PlanRecord | undefined,
): PlanRecord {
  if (existing === undefined) {
    return {
      plan: command.plan,
      name: command.name,
      createdAt: command.createdAt,
      timeZone: null,
      effectiveTimeZone: command.effectiveTimeZone,
    };
  }
  if (existing.name === command.name) return existing;
  return {
    plan: existing.plan,
    name: command.name,
    createdAt: existing.createdAt,
    timeZone: existing.timeZone,
    effectiveTimeZone: existing.effectiveTimeZone,
  };
}
