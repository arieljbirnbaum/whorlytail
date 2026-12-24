import { resolveInstantMs } from "./datetime.ts";
import { type DependencyEdge, goalIsBlocked } from "./dependencies.ts";
import {
  type DoBandView,
  type DoLayout,
  type DoPlacement,
  doSignpostLabel,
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

export type FocusNeighborKind = "blocks" | "blockedBy" | "parent" | "child";

export type FocusNeighbor = {
  readonly goal: string;
  readonly title: string;
  readonly kind: FocusNeighborKind;
};

export type FocusMarker =
  | "current-cycle"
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
    bands: layout.bands.map((band) =>
      bandWithoutGoals(band, (row) => !overdue.has(row.goal)),
    ),
  };
}

export type FocusLaneId = "finished" | "unfinished" | "now" | "next" | "later";

export type FocusLaneLayout = {
  readonly finished: readonly DoPlacement[];
  readonly unfinished: readonly DoPlacement[];
  readonly unfinishedCycles: readonly ReviewableCycle[];
  readonly now: readonly DoPlacement[];
  readonly next: readonly DoPlacement[];
  readonly later: readonly DoPlacement[];
  readonly empty: boolean;
};

export function layoutFocusLanes(input: {
  readonly layout: DoLayout;
  readonly unfinishedCycles: readonly ReviewableCycle[];
}): FocusLaneLayout {
  const overdue = overduePlacements(input.layout);
  const focused = layoutFocusBands(input.layout);
  const placements = allFocusPlacements(focused);
  const overdueIds = new Set(overdue.map((row) => row.goal));
  const finished: DoPlacement[] = [];
  const unfinished: DoPlacement[] = [...overdue];
  const now: DoPlacement[] = [];
  const next: DoPlacement[] = [];
  const later: DoPlacement[] = [];
  const seenUnfinished = new Set(overdueIds);

  for (const row of placements) {
    if (isFinished(row.state)) {
      finished.push(row);
      continue;
    }
    if (row.overdue || row.onEndedCycle) {
      if (!seenUnfinished.has(row.goal)) {
        unfinished.push(row);
        seenUnfinished.add(row.goal);
      }
      continue;
    }
    if (row.band.kind === "now") {
      now.push(row);
      continue;
    }
    if (row.band.kind === "next") {
      next.push(row);
      continue;
    }
    later.push(row);
  }

  finished.sort(compareFocusRows);
  unfinished.sort(compareFocusRows);
  now.sort(compareFocusRows);
  next.sort(compareFocusRows);
  later.sort(compareLaterRows);

  const empty =
    finished.length === 0 &&
    unfinished.length === 0 &&
    input.unfinishedCycles.length === 0 &&
    now.length === 0 &&
    next.length === 0 &&
    later.length === 0;

  return {
    finished,
    unfinished,
    unfinishedCycles: input.unfinishedCycles,
    now,
    next,
    later,
    empty,
  };
}

export function layoutFocusBands(layout: DoLayout): DoLayout {
  const withoutOverdue = layoutWithoutOverdue(layout);
  const withoutEndedLater = {
    currentCycles: withoutOverdue.currentCycles,
    bands: withoutOverdue.bands.map((band) => {
      if (band.band.kind !== "further") return band;
      return bandWithoutGoals(band, (row) => !row.onEndedCycle);
    }),
  };
  if (withoutEndedLater.currentCycles.length === 0) return withoutEndedLater;
  const displaced: DoPlacement[] = [];
  const bands = withoutEndedLater.bands.map((band) => {
    if (band.band.kind !== "now") return band;
    for (const row of [...band.shown, ...band.hidden]) {
      if (!row.inCurrentCycle && !row.onEndedCycle) {
        displaced.push({
          ...row,
          band: { kind: "further" },
        });
      }
    }
    return bandWithoutGoals(band, (row) => row.inCurrentCycle);
  });
  if (displaced.length === 0) {
    return { currentCycles: withoutEndedLater.currentCycles, bands };
  }
  const laterIndex = bands.findIndex((band) => band.band.kind === "further");
  if (laterIndex < 0) {
    return {
      currentCycles: withoutEndedLater.currentCycles,
      bands: [
        ...bands,
        bandWithRows({
          band: { kind: "further" },
          rows: displaced,
          budget: displaced.length,
        }),
      ],
    };
  }
  const later = bands[laterIndex];
  if (later === undefined) {
    return { currentCycles: withoutEndedLater.currentCycles, bands };
  }
  const laterBudget =
    later.signpost === null
      ? later.shown.length + displaced.length
      : later.shown.length;
  const nextBands = [...bands];
  nextBands[laterIndex] = bandWithRows({
    band: later.band,
    rows: [...later.shown, ...later.hidden, ...displaced],
    budget: laterBudget,
  });
  return { currentCycles: withoutEndedLater.currentCycles, bands: nextBands };
}

function bandWithoutGoals(
  band: DoBandView,
  keep: (row: DoPlacement) => boolean,
): DoBandView {
  const shownKept = band.shown.filter(keep);
  const hiddenKept = band.hidden.filter(keep);
  const vacancies = Math.max(0, band.shown.length - shownKept.length);
  const promoted = hiddenKept.slice(0, vacancies);
  return bandView({
    band: band.band,
    shown: [...shownKept, ...promoted],
    hidden: hiddenKept.slice(promoted.length),
  });
}

function bandWithRows(input: {
  readonly band: DoBandView["band"];
  readonly rows: readonly DoPlacement[];
  readonly budget: number;
}): DoBandView {
  const shown = input.rows.slice(0, Math.max(0, input.budget));
  const hidden = input.rows.slice(shown.length);
  return bandView({
    band: input.band,
    shown,
    hidden,
  });
}

function bandView(input: {
  readonly band: DoBandView["band"];
  readonly shown: readonly DoPlacement[];
  readonly hidden: readonly DoPlacement[];
}): DoBandView {
  return {
    band: input.band,
    shown: input.shown,
    hidden: input.hidden,
    signpost:
      input.hidden.length === 0
        ? null
        : {
            count: input.hidden.length,
            label: doSignpostLabel(input.band, input.hidden.length),
          },
  };
}

export function focusMarkers(input: {
  readonly placement: DoPlacement;
  readonly blocked: boolean;
}): readonly FocusMarker[] {
  const markers: FocusMarker[] = [];
  if (input.placement.inCurrentCycle) markers.push("current-cycle");
  if (input.placement.overdue) markers.push("overdue");
  if (input.blocked) markers.push("blocked");
  if (input.placement.rowKind === "closeOut") markers.push("close-out");
  if (input.placement.rowKind === "actionableInNext")
    markers.push("actionable-in-next");
  return markers;
}

export function markerLabel(marker: FocusMarker): string {
  if (marker === "current-cycle") return "Current cycle";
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

function allFocusPlacements(layout: DoLayout): readonly DoPlacement[] {
  const seen = new Set<string>();
  const rows: DoPlacement[] = [];
  for (const band of layout.bands) {
    for (const row of [...band.shown, ...band.hidden]) {
      if (seen.has(row.goal)) continue;
      seen.add(row.goal);
      rows.push(row);
    }
  }
  return rows;
}

function compareFocusRows(left: DoPlacement, right: DoPlacement): number {
  if (
    left.dueMs !== null &&
    right.dueMs !== null &&
    left.dueMs !== right.dueMs
  ) {
    return left.dueMs - right.dueMs;
  }
  return left.goal.localeCompare(right.goal);
}

function compareLaterRows(left: DoPlacement, right: DoPlacement): number {
  if (left.depth !== right.depth) return left.depth - right.depth;
  return compareFocusRows(left, right);
}

function neighborKindOrder(kind: FocusNeighborKind): number {
  if (kind === "blockedBy") return 0;
  if (kind === "blocks") return 1;
  if (kind === "parent") return 2;
  return 3;
}
