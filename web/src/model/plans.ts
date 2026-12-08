import { type PlanRecord, samePlan } from "../domain/plans.ts";

export interface Plans {
  readonly version: number;
  readonly plans: readonly PlanRecord[];
}

export function emptyPlansState(): Plans {
  return { version: 0, plans: [] };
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

export function replacePlansState(
  state: Plans,
  version: number,
  plans: readonly PlanRecord[],
): Plans {
  return {
    version,
    plans: mergePlans(state.plans, plans),
  };
}

export function hasConfirmedPlan(state: Plans, plan: string): boolean {
  return state.plans.some((entry) => entry.plan === plan);
}
