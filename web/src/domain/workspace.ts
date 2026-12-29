import type { GoalPlan, TrackId } from "./ids.ts";
import { PLAN_ACCENTS } from "./planAccent.ts";
import type { PlacedCycle, PlanTables } from "./planTables.ts";
import type { Rows } from "./rows.ts";
import { scaleDurationMs, scaleOfDuration, type TrackScale } from "./scale.ts";
import { instantMs } from "./time.ts";
import type {
  CycleMembership,
  CycleRow,
  DependencyEdge,
  Goal,
  ParentEdge,
  PlanAccentAssignment,
  PlanListing,
  SchedulePlacement,
  TrackLayout,
} from "./types.ts";

export type WorkspaceSnapshot = {
  readonly plans: readonly PlanListing[];
  readonly planAccents: readonly PlanAccentAssignment[];
  readonly tracks: readonly TrackLayout[];
  readonly cycles: readonly CycleRow[];
  readonly cycleMemberships: readonly CycleMembership[];
  readonly goals: readonly Goal[];
  readonly schedule: readonly SchedulePlacement[];
  readonly blocks: readonly DependencyEdge[];
  readonly parents: readonly ParentEdge[];
  readonly goalPlans: readonly GoalPlan[];
  readonly planTables: readonly StoredPlanTables[];
};

export type StoredPlanTables = {
  readonly plan: string;
  readonly tables: PlanTables;
};

const EMPTY_TRACK_SCALE: TrackScale = "week";

function medianDurationMs(cycles: readonly PlacedCycle[]): number | null {
  const durations = cycles
    .map(
      ({ interval }) =>
        instantMs(interval.endTime) - instantMs(interval.startTime),
    )
    .toSorted((left, right) => left - right);
  return durations[Math.floor(durations.length / 2)] ?? null;
}

type ScaledTrack = {
  readonly track: TrackId;
  readonly scale: TrackScale;
  readonly index: number;
};

/** An empty track looks like the track beside it. */
export function scaledTracks(tables: PlanTables): readonly ScaledTrack[] {
  const cycles = Object.values(tables.cycles);
  const measured = tables.trackOrder.map((track) => {
    const duration = medianDurationMs(
      cycles.filter((cycle) => cycle.track === track),
    );
    const measuredScale = duration === null ? null : scaleOfDuration(duration);
    return tables.trackScales[track]?.scale ?? measuredScale;
  });
  let neighbour = measured.find((scale) => scale !== null) ?? EMPTY_TRACK_SCALE;
  return tables.trackOrder.map((track, index) => {
    neighbour = measured[index] ?? neighbour;
    return { track, scale: neighbour, index };
  });
}

function byCreation(left: PlanListing, right: PlanListing): number {
  const difference = Date.parse(left.createdAt) - Date.parse(right.createdAt);
  return difference === 0 ? left.plan.localeCompare(right.plan) : difference;
}

/**
 * An unchosen track scale or plan accent follows from the data, so every client
 * shows the same plan the same way.
 */
export function workspaceFromPlans(
  plans: Rows<PlanListing>,
  tablesByPlan: ReadonlyMap<string, PlanTables>,
): WorkspaceSnapshot {
  const oldestFirst = Object.values(plans).toSorted(byCreation);
  const contents = oldestFirst.flatMap(({ plan }) => {
    const tables = tablesByPlan.get(plan);
    return tables === undefined ? [] : [{ plan, tables }];
  });
  const cycles = contents.flatMap(({ tables }) => Object.values(tables.cycles));

  return {
    plans: oldestFirst,
    planAccents: oldestFirst.flatMap(({ plan, accent: chosen }, index) => {
      const accent = chosen ?? PLAN_ACCENTS[index % PLAN_ACCENTS.length];
      return accent === undefined ? [] : [{ plan, accent }];
    }),
    tracks: contents
      .toReversed()
      .flatMap(({ plan, tables }) =>
        scaledTracks(tables).map((track) => ({ ...track, plan })),
      )
      .toSorted(
        (left, right) =>
          scaleDurationMs(right.scale) - scaleDurationMs(left.scale),
      )
      .map((track, order) => ({ ...track, order })),
    cycles: cycles.map(({ cycle, interval }) => ({ cycle, interval })),
    cycleMemberships: cycles.map(({ cycle, track }) => ({ cycle, track })),
    goals: contents.flatMap(({ tables }) => Object.values(tables.goals)),
    schedule: contents.flatMap(({ tables }) => Object.values(tables.schedule)),
    blocks: contents.flatMap(({ tables }) => Object.values(tables.blocks)),
    parents: contents.flatMap(({ tables }) => Object.values(tables.parents)),
    goalPlans: contents.flatMap(({ plan, tables }) =>
      Object.values(tables.goals).map(({ goal }) => ({ goal, plan })),
    ),
    planTables: contents,
  };
}
