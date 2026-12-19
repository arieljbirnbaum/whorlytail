import { resolveInstantMs } from "./datetime.ts";
import { type DependencyEdge, goalIsBlocked } from "./dependencies.ts";
import {
  type CurrentCycleRef,
  type DoLayout,
  type DoPlacement,
  findCurrentCycles,
} from "./do.ts";
import {
  type GoalRecord,
  type GoalState,
  type GoalStateMap,
  isFinished,
} from "./goals.ts";
import type { ParentLink } from "./parents.ts";
import type { SchedulePlacement } from "./schedule.ts";
import type { WireTrackRow } from "./tracks.ts";

export type ReviewableCycle = {
  readonly track: string;
  readonly cycle: string;
  readonly endMs: number;
  readonly unfinishedCount: number;
};

export type ChronometerWell = {
  readonly track: string;
  readonly cycle: string | null;
  readonly startMs: number | null;
  readonly endMs: number | null;
  readonly elapsedFraction: number | null;
};

export type FocusNeighborKind = "blocks" | "blockedBy" | "parent" | "child";

export type FocusNeighbor = {
  readonly goal: string;
  readonly title: string;
  readonly kind: FocusNeighborKind;
};

export type FocusMarker =
  | "current-cycle"
  | "out-of-cycle"
  | "overdue"
  | "blocked"
  | "close-out"
  | "actionable-in-next";

export function reviewableCycles(input: {
  readonly tracks: readonly WireTrackRow[];
  readonly schedule: readonly SchedulePlacement[];
  readonly goals: ReadonlyMap<string, GoalRecord>;
  readonly nowMs: number;
  readonly finishedCycles: ReadonlySet<string>;
}): readonly ReviewableCycle[] {
  const found: ReviewableCycle[] = [];
  for (const track of input.tracks) {
    for (const cycle of track.cycles) {
      if (input.finishedCycles.has(cycle.cycle)) continue;
      const endMs = resolveInstantMs(cycle.interval.endTime);
      if (endMs === null || endMs > input.nowMs) continue;
      const occupants = input.schedule.filter(
        (row) => row.cycle === cycle.cycle,
      );
      let unfinishedCount = 0;
      for (const row of occupants) {
        const goal = input.goals.get(row.goal);
        if (goal === undefined) continue;
        if (!isFinished(goal.state)) unfinishedCount += 1;
      }
      found.push({
        track: track.track,
        cycle: cycle.cycle,
        endMs,
        unfinishedCount,
      });
    }
  }
  found.sort((left, right) => {
    if (left.endMs !== right.endMs) return right.endMs - left.endMs;
    return left.cycle.localeCompare(right.cycle);
  });
  return found;
}

export function chronometerWells(input: {
  readonly tracks: readonly WireTrackRow[];
  readonly nowMs: number;
}): readonly ChronometerWell[] {
  const current = findCurrentCycles(input.tracks, input.nowMs);
  const byTrack = new Map(current.map((item) => [item.track, item]));
  return input.tracks.map((track) => {
    const cycle = byTrack.get(track.track);
    if (cycle === undefined) {
      return {
        track: track.track,
        cycle: null,
        startMs: null,
        endMs: null,
        elapsedFraction: null,
      };
    }
    return {
      track: track.track,
      cycle: cycle.cycle,
      startMs: cycle.startMs,
      endMs: cycle.endMs,
      elapsedFraction: elapsedFraction(cycle, input.nowMs),
    };
  });
}

export function overduePlacements(layout: DoLayout): readonly DoPlacement[] {
  const found: DoPlacement[] = [];
  for (const band of layout.bands) {
    for (const row of [...band.shown, ...band.hidden]) {
      if (row.overdue) found.push(row);
    }
  }
  found.sort((left, right) => {
    if (
      left.dueMs !== null &&
      right.dueMs !== null &&
      left.dueMs !== right.dueMs
    )
      return left.dueMs - right.dueMs;
    return left.goal.localeCompare(right.goal);
  });
  return found;
}

export function layoutWithoutOverdue(layout: DoLayout): DoLayout {
  const overdue = new Set(
    overduePlacements(layout).map((placement) => placement.goal),
  );
  if (overdue.size === 0) return layout;
  return {
    currentCycles: layout.currentCycles,
    bands: layout.bands.map((band) => ({
      band: band.band,
      shown: band.shown.filter((row) => !overdue.has(row.goal)),
      hidden: band.hidden.filter((row) => !overdue.has(row.goal)),
      signpost: band.signpost,
    })),
  };
}

export function layoutFocusBands(layout: DoLayout): DoLayout {
  const withoutOverdue = layoutWithoutOverdue(layout);
  if (withoutOverdue.currentCycles.length === 0) return withoutOverdue;
  const displaced: DoPlacement[] = [];
  const bands = withoutOverdue.bands.map((band) => {
    if (band.band.kind !== "now") return band;
    const keptShown = band.shown.filter((row) => row.inCurrentCycle);
    const keptHidden = band.hidden.filter((row) => row.inCurrentCycle);
    for (const row of [...band.shown, ...band.hidden]) {
      if (!row.inCurrentCycle) {
        displaced.push({
          ...row,
          band: { kind: "further" },
        });
      }
    }
    return {
      band: band.band,
      shown: keptShown,
      hidden: keptHidden,
      signpost:
        keptHidden.length === 0
          ? null
          : {
              count: keptHidden.length,
              label: `${String(keptHidden.length)} more you could start`,
            },
    };
  });
  if (displaced.length === 0) {
    return { currentCycles: withoutOverdue.currentCycles, bands };
  }
  const laterIndex = bands.findIndex((band) => band.band.kind === "further");
  if (laterIndex < 0) {
    return {
      currentCycles: withoutOverdue.currentCycles,
      bands: [
        ...bands,
        {
          band: { kind: "further" },
          shown: displaced,
          hidden: [],
          signpost: null,
        },
      ],
    };
  }
  const later = bands[laterIndex];
  if (later === undefined) {
    return { currentCycles: withoutOverdue.currentCycles, bands };
  }
  const nextBands = [...bands];
  nextBands[laterIndex] = {
    band: later.band,
    shown: [...later.shown, ...displaced],
    hidden: later.hidden,
    signpost: later.signpost,
  };
  return { currentCycles: withoutOverdue.currentCycles, bands: nextBands };
}

export function focusMarkers(input: {
  readonly placement: DoPlacement;
  readonly blocked: boolean;
}): readonly FocusMarker[] {
  const markers: FocusMarker[] = [];
  if (input.placement.inCurrentCycle) markers.push("current-cycle");
  else if (input.placement.band.kind === "now") markers.push("out-of-cycle");
  if (input.placement.overdue) markers.push("overdue");
  if (input.blocked) markers.push("blocked");
  if (input.placement.rowKind === "closeOut") markers.push("close-out");
  if (input.placement.rowKind === "actionableInNext")
    markers.push("actionable-in-next");
  return markers;
}

export function markerLabel(marker: FocusMarker): string {
  if (marker === "current-cycle") return "Current cycle";
  if (marker === "out-of-cycle") return "Outside current cycle";
  if (marker === "overdue") return "Overdue";
  if (marker === "blocked") return "Blocked";
  if (marker === "close-out") return "Close-out";
  return "Could act now";
}

export function focusNeighbors(input: {
  readonly goal: string;
  readonly goals: ReadonlyMap<string, GoalRecord>;
  readonly blocks: readonly DependencyEdge[];
  readonly parents: readonly ParentLink[];
}): readonly FocusNeighbor[] {
  const neighbors: FocusNeighbor[] = [];
  for (const edge of input.blocks) {
    if (edge.blocker === input.goal) {
      const record = input.goals.get(edge.blocked);
      if (record !== undefined) {
        neighbors.push({
          goal: edge.blocked,
          title: record.title,
          kind: "blocks",
        });
      }
    }
    if (edge.blocked === input.goal) {
      const record = input.goals.get(edge.blocker);
      if (record !== undefined) {
        neighbors.push({
          goal: edge.blocker,
          title: record.title,
          kind: "blockedBy",
        });
      }
    }
  }
  for (const link of input.parents) {
    if (link.child === input.goal) {
      const record = input.goals.get(link.parent);
      if (record !== undefined) {
        neighbors.push({
          goal: link.parent,
          title: record.title,
          kind: "parent",
        });
      }
    }
    if (link.parent === input.goal) {
      const record = input.goals.get(link.child);
      if (record !== undefined) {
        neighbors.push({
          goal: link.child,
          title: record.title,
          kind: "child",
        });
      }
    }
  }
  neighbors.sort((left, right) => {
    const kindOrder =
      neighborKindOrder(left.kind) - neighborKindOrder(right.kind);
    if (kindOrder !== 0) return kindOrder;
    return left.title.localeCompare(right.title);
  });
  return neighbors;
}

export function neighborKindLabel(kind: FocusNeighborKind): string {
  if (kind === "blocks") return "Blocks";
  if (kind === "blockedBy") return "Blocked by";
  if (kind === "parent") return "Parent";
  return "Child";
}

export function goalStatesMap(
  goals: ReadonlyMap<string, GoalRecord>,
): GoalStateMap {
  const states = new Map<string, GoalState>();
  for (const [id, record] of goals) states.set(id, record.state);
  return states;
}

export function isGoalBlocked(
  goal: string,
  blocks: readonly DependencyEdge[],
  goals: ReadonlyMap<string, GoalRecord>,
): boolean {
  return goalIsBlocked(goal, blocks, goalStatesMap(goals));
}

export function nextCycleForPunt(input: {
  readonly tracks: readonly WireTrackRow[];
  readonly nowMs: number;
  readonly fromCycle: string | null;
}): string | null {
  const ordered: { cycle: string; startMs: number }[] = [];
  for (const track of input.tracks) {
    for (const cycle of track.cycles) {
      const startMs = resolveInstantMs(cycle.interval.startTime);
      if (startMs === null) continue;
      ordered.push({ cycle: cycle.cycle, startMs });
    }
  }
  ordered.sort((left, right) => {
    if (left.startMs !== right.startMs) return left.startMs - right.startMs;
    return left.cycle.localeCompare(right.cycle);
  });
  if (input.fromCycle !== null) {
    const index = ordered.findIndex((row) => row.cycle === input.fromCycle);
    if (index >= 0) {
      const after = ordered
        .slice(index + 1)
        .find((row) => row.startMs > input.nowMs);
      if (after !== undefined) return after.cycle;
    }
  }
  const future = ordered.find((row) => row.startMs > input.nowMs);
  return future === undefined ? null : future.cycle;
}

function elapsedFraction(cycle: CurrentCycleRef, nowMs: number): number {
  const span = cycle.endMs - cycle.startMs;
  if (span <= 0) return 1;
  const elapsed = nowMs - cycle.startMs;
  if (elapsed <= 0) return 0;
  if (elapsed >= span) return 1;
  return elapsed / span;
}

function neighborKindOrder(kind: FocusNeighborKind): number {
  if (kind === "blockedBy") return 0;
  if (kind === "blocks") return 1;
  if (kind === "parent") return 2;
  return 3;
}
