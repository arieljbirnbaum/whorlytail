export type PlanId = string;
export type TrackId = string;
export type CycleId = string;
export type GoalId = string;
export type DependencyId = string;

export function goalIdIn(plan: PlanId, uuid: string): GoalId {
  return `${plan}/goal/${uuid}`;
}

export function trackIdIn(plan: PlanId, uuid: string): TrackId {
  return `${plan}/track/${uuid}`;
}

export function cycleIdIn(plan: PlanId, uuid: string): CycleId {
  return `${plan}/cycle/${uuid}`;
}

export type GoalPlan = {
  readonly goal: GoalId;
  readonly plan: PlanId;
};
