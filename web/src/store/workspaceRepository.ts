import type {
  CycleMembership,
  CycleRow,
  DependencyEdge,
  Goal,
  PlanAccentAssignment,
  PlanListing,
  SchedulePlacement,
  TrackLayout,
} from "../domain/types.ts";

export type WorkspaceSnapshot = {
  readonly nowMs: number;
  readonly plans: readonly PlanListing[];
  readonly planAccents: readonly PlanAccentAssignment[];
  readonly tracks: readonly TrackLayout[];
  readonly cycles: readonly CycleRow[];
  readonly cycleMemberships: readonly CycleMembership[];
  readonly goals: readonly Goal[];
  readonly schedule: readonly SchedulePlacement[];
  readonly blocks: readonly DependencyEdge[];
};

export type WorkspaceRepository = {
  readonly read: () => WorkspaceSnapshot;
};
