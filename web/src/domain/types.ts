import type { CycleId, GoalId, PlanId, TrackId } from "./ids.ts";
import type { PlanAccentId } from "./planAccent.ts";
import type { TrackScale } from "./scale.ts";
import type { DateTime } from "./time.ts";

export type GoalState =
  | "needsAction"
  | "inProgress"
  | "completed"
  | "cancelled";

export type PlanListing = {
  readonly plan: PlanId;
  readonly name: string;
  readonly createdAt: string;
  readonly timeZone: string | null;
  readonly effectiveTimeZone: string;
};

export type PlanAccentAssignment = {
  readonly plan: PlanId;
  readonly accent: PlanAccentId;
};

export type TrackLayout = {
  readonly track: TrackId;
  readonly plan: PlanId;
  readonly order: number;
  readonly scale: TrackScale;
};

export type CycleInterval = {
  readonly startTime: DateTime;
  readonly endTime: DateTime;
};

export type CycleRow = {
  readonly cycle: CycleId;
  readonly interval: CycleInterval;
};

export type CycleMembership = {
  readonly cycle: CycleId;
  readonly track: TrackId;
};

export type Goal = {
  readonly goal: GoalId;
  readonly title: string;
  readonly description: string;
  readonly state: GoalState;
};

export type SchedulePlacement = {
  readonly goal: GoalId;
  readonly cycle: CycleId;
};

export type DependencyEdge = {
  readonly blocker: GoalId;
  readonly blocked: GoalId;
};
