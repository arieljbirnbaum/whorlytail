import { z } from "zod";
import { uniqueOn } from "../json.ts";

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

export interface PlanCreateFields {
  readonly plan: string;
  readonly name: string;
  readonly createdAt: string;
  readonly effectiveTimeZone: string;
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

export function recordFromCreate(
  fields: PlanCreateFields,
  existing: PlanRecord | undefined,
): PlanRecord {
  if (existing === undefined) {
    return {
      plan: fields.plan,
      name: fields.name,
      createdAt: fields.createdAt,
      timeZone: null,
      effectiveTimeZone: fields.effectiveTimeZone,
    };
  }
  if (existing.name === fields.name) return existing;
  return {
    plan: existing.plan,
    name: fields.name,
    createdAt: existing.createdAt,
    timeZone: existing.timeZone,
    effectiveTimeZone: existing.effectiveTimeZone,
  };
}

export function confirmCreate(
  plans: readonly PlanRecord[],
  fields: PlanCreateFields,
): readonly PlanRecord[] {
  const existing = plans.find((plan) => plan.plan === fields.plan);
  const record = recordFromCreate(fields, existing);
  if (existing !== undefined && samePlan(existing, record)) return plans;
  if (existing === undefined) return [...plans, record];
  return plans.map((plan) => (plan.plan === fields.plan ? record : plan));
}

export function confirmRename(
  plans: readonly PlanRecord[],
  plan: string,
  name: string,
): readonly PlanRecord[] {
  return plans.map((record) => {
    if (record.plan !== plan) return record;
    if (record.name === name) return record;
    return {
      plan: record.plan,
      name,
      createdAt: record.createdAt,
      timeZone: record.timeZone,
      effectiveTimeZone: record.effectiveTimeZone,
    };
  });
}
