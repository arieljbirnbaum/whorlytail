import type { TrackId } from "./ids.ts";
import { type Rows, rowsBy } from "./rows.ts";
import type {
  CycleReview,
  CycleRow,
  DependencyEdge,
  DueRow,
  Goal,
  GoalOutcome,
  ParentEdge,
  PlanSnapshot,
  SchedulePlacement,
  TrackScaleRow,
} from "./types.ts";

export type PlacedCycle = CycleRow & { readonly track: TrackId };

/** One plan, normalized. Every table is keyed by the id that owns the row. */
export type PlanTables = {
  readonly goals: Rows<Goal>;
  readonly blocks: Rows<DependencyEdge>;
  readonly parents: Rows<ParentEdge>;
  readonly trackOrder: readonly TrackId[];
  readonly cycles: Rows<PlacedCycle>;
  readonly schedule: Rows<SchedulePlacement>;
  readonly dues: Rows<DueRow>;
  readonly cycleReviews: Rows<CycleReview>;
  readonly goalOutcomes: Rows<GoalOutcome>;
  readonly trackScales: Rows<TrackScaleRow>;
};

export const EMPTY_PLAN_TABLES: PlanTables = {
  goals: {},
  blocks: {},
  parents: {},
  trackOrder: [],
  cycles: {},
  schedule: {},
  dues: {},
  cycleReviews: {},
  goalOutcomes: {},
  trackScales: {},
};

export function dependencyId(edge: DependencyEdge): string {
  return `${edge.blocker}->${edge.blocked}`;
}

export function tablesFromSnapshot(snapshot: PlanSnapshot): PlanTables {
  return {
    goals: rowsBy(snapshot.goals, (goal) => goal.goal),
    blocks: rowsBy(snapshot.blocks, dependencyId),
    parents: rowsBy(snapshot.parents, (edge) => edge.child),
    trackOrder: snapshot.tracks.map((track) => track.track),
    cycles: rowsBy(
      snapshot.tracks.flatMap(({ track, cycles }) =>
        cycles.map((cycle) => ({ ...cycle, track })),
      ),
      (cycle) => cycle.cycle,
    ),
    schedule: rowsBy(snapshot.schedule, (placement) => placement.goal),
    dues: rowsBy(snapshot.dues, (due) => due.goal),
    cycleReviews: rowsBy(snapshot.cycleReviews, (review) => review.cycle),
    goalOutcomes: rowsBy(snapshot.goalOutcomes, (outcome) => outcome.goal),
    trackScales: rowsBy(snapshot.trackScales, (scale) => scale.track),
  };
}

export function snapshotFromTables(tables: PlanTables): PlanSnapshot {
  const cycles = Object.values(tables.cycles);
  return {
    goals: Object.values(tables.goals),
    blocks: Object.values(tables.blocks),
    parents: Object.values(tables.parents),
    tracks: tables.trackOrder.map((track) => ({
      track,
      cycles: cycles
        .filter((cycle) => cycle.track === track)
        .map(({ cycle, interval }) => ({ cycle, interval })),
    })),
    schedule: Object.values(tables.schedule),
    dues: Object.values(tables.dues),
    cycleReviews: Object.values(tables.cycleReviews),
    goalOutcomes: Object.values(tables.goalOutcomes),
    trackScales: Object.values(tables.trackScales),
  };
}
