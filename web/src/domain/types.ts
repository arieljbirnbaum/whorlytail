import type { Goal } from "../protocol/schema.generated.ts";
import type { CycleId, PlanId, TrackId } from "./ids.ts";
import type { PlanAccentId } from "./planAccent.ts";
import type { TrackScale } from "./scale.ts";

export type {
  BacklogCommand,
  BacklogStep,
  CycleInterval,
  CycleReview,
  CycleRow,
  DateTime,
  DependencyEdge,
  DueRow,
  Goal,
  GoalOutcome,
  ParentEdge,
  PlanCommand,
  PlanListing,
  PlanSnapshot,
  SchedulePlacement,
  TrackScaleRow,
} from "../protocol/schema.generated.ts";

export type GoalState = Goal["state"];

export type PlanAccentAssignment = {
  readonly plan: PlanId;
  readonly accent: PlanAccentId;
};

export type TrackLayout = {
  readonly track: TrackId;
  readonly plan: PlanId;
  readonly order: number;
  readonly index: number;
  readonly scale: TrackScale;
};

export type CycleMembership = {
  readonly cycle: CycleId;
  readonly track: TrackId;
};
