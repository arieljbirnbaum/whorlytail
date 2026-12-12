import {
  cycleContainsInstant,
  resolveInstantMs,
  sameLocalDay,
} from "./datetime.ts";
import { type DependencyEdge, goalIsBlocked } from "./dependencies.ts";
import {
  type GoalRecord,
  type GoalState,
  type GoalStateMap,
  isFinished,
} from "./goals.ts";
import type { ParentLink } from "./parents.ts";
import type { DueRow, SchedulePlacement } from "./schedule.ts";
import type { WireCycleRow, WireTrackRow } from "./tracks.ts";

export const detailBudgetScales = [
  "rowShares",
  "nowFirst",
  "thinnerWithDistance",
  "oneGoalThenSignpost",
] as const;

export type DetailBudgetScale = (typeof detailBudgetScales)[number];

export const pastWindows = [
  "today",
  "thisCycleSoFar",
  "thisCycleAndPrevious",
  "noCutoff",
  "shortCount",
] as const;

export type PastWindow = (typeof pastWindows)[number];

export const finishedParentPlacements = [
  "closeOut",
  "ordinaryGoal",
  "behindSignpost",
  "inNextSignalled",
] as const;

export type FinishedParentPlacement = (typeof finishedParentPlacements)[number];

export const bandOrders = [
  "duePoint",
  "cycleThenDue",
  "inProgressThenDue",
  "fewestSteps",
  "manual",
] as const;

export type BandOrder = (typeof bandOrders)[number];

export type DoingExperiments = {
  readonly detailBudget: DetailBudgetScale;
  readonly pastWindow: PastWindow;
  readonly finishedParent: FinishedParentPlacement;
  readonly bandOrder: BandOrder;
};

export type DoingBandKind = "past" | "now" | "next" | "further";

export type DoingBandId =
  | { readonly kind: "past" }
  | { readonly kind: "now" }
  | { readonly kind: "next" }
  | { readonly kind: "further"; readonly depth: number };

export type DoingRowKind =
  | "ordinary"
  | "closeOut"
  | "inProgressBlocked"
  | "actionableInNext";

export type DoingPlacement = {
  readonly goal: string;
  readonly state: GoalState;
  readonly band: DoingBandId;
  readonly depth: number;
  readonly inCurrentCycle: boolean;
  readonly overdue: boolean;
  readonly prominence: "full" | "quiet";
  readonly rowKind: DoingRowKind;
  readonly dueMs: number | null;
  readonly pastInstantMs: number | null;
};

export type DoingSignpost = {
  readonly count: number;
  readonly label: string;
};

export type DoingBandView = {
  readonly band: DoingBandId;
  readonly shown: readonly DoingPlacement[];
  readonly hidden: readonly DoingPlacement[];
  readonly signpost: DoingSignpost | null;
};

export type CurrentCycleRef = {
  readonly track: string;
  readonly cycle: string;
  readonly startMs: number;
  readonly endMs: number;
};

export type DoingLayout = {
  readonly currentCycles: readonly CurrentCycleRef[];
  readonly bands: readonly DoingBandView[];
};

export type DoingLayoutInput = {
  readonly goals: ReadonlyMap<string, GoalRecord>;
  readonly blocks: readonly DependencyEdge[];
  readonly parents: readonly ParentLink[];
  readonly tracks: readonly WireTrackRow[];
  readonly schedule: readonly SchedulePlacement[];
  readonly dues: readonly DueRow[];
  readonly nowMs: number;
  readonly timeZone: string;
  readonly viewportHeightPx: number;
  readonly rowHeightPx: number;
  readonly shortPastCount: number;
  readonly experiments: DoingExperiments;
  readonly expandedBandKeys: ReadonlySet<string>;
};

export function bandKey(band: DoingBandId): string {
  if (band.kind === "further") return `further:${String(band.depth)}`;
  return band.kind;
}

export function initialDoingExperiments(): DoingExperiments {
  return {
    detailBudget: "rowShares",
    pastWindow: "thisCycleSoFar",
    finishedParent: "ordinaryGoal",
    bandOrder: "cycleThenDue",
  };
}

export function layoutDoing(input: DoingLayoutInput): DoingLayout {
  const states = goalStateMap(input.goals);
  const depths = dependencyDepths(input.goals, input.blocks, states);
  const currentCycles = findCurrentCycles(input.tracks, input.nowMs);
  const currentCycleIds = new Set(currentCycles.map((item) => item.cycle));
  const dueByGoal = dueMap(input.dues);
  const scheduleByGoal = scheduleMap(input.schedule);
  const cycleById = cycleIndex(input.tracks);

  const placed: DoingPlacement[] = [];
  for (const record of input.goals.values()) {
    placed.push(
      placeGoal({
        record,
        states,
        blocks: input.blocks,
        parents: input.parents,
        depths,
        nowMs: input.nowMs,
        dueByGoal,
        scheduleByGoal,
        cycleById,
        currentCycleIds,
        experiments: input.experiments,
      }),
    );
  }

  const pastMembers = selectPastMembers({
    placements: placed.filter((item) => item.band.kind === "past"),
    window: input.experiments.pastWindow,
    nowMs: input.nowMs,
    timeZone: input.timeZone,
    currentCycles,
    tracks: input.tracks,
    shortPastCount: input.shortPastCount,
  });

  const active = placed.filter((item) => item.band.kind !== "past");
  const orderedPast = orderBand(
    pastMembers.inside,
    input.experiments.bandOrder,
    "past",
  );
  const banded = groupByBand([...orderedPast, ...active]);
  const orderedBands = [...banded.entries()].map(([key, rows]) => {
    const band = rows[0]?.band ?? { kind: "past" as const };
    const ordered =
      band.kind === "past"
        ? rows
        : orderBand(rows, input.experiments.bandOrder, band.kind);
    return { key, band, rows: ordered };
  });
  orderedBands.sort((left, right) => compareBands(left.band, right.band));

  const budgets = bandBudgets({
    scale: input.experiments.detailBudget,
    bands: orderedBands.map((item) => item.band),
    viewportHeightPx: input.viewportHeightPx,
    rowHeightPx: input.rowHeightPx,
  });

  const views: DoingBandView[] = [];
  for (const item of orderedBands) {
    const budget = budgets.get(bandKey(item.band)) ?? 0;
    const expanded = input.expandedBandKeys.has(item.key);
    const split = splitByBudget({
      rows: item.rows,
      budget,
      expanded,
      band: item.band,
      olderPast: item.band.kind === "past" ? pastMembers.older : [],
    });
    views.push(split);
  }

  if (
    pastMembers.older.length > 0 &&
    !views.some((view) => view.band.kind === "past")
  ) {
    views.unshift({
      band: { kind: "past" },
      shown: [],
      hidden: pastMembers.older,
      signpost: {
        count: pastMembers.older.length,
        label: pastSignpostLabel(pastMembers.older.length),
      },
    });
  }

  return { currentCycles, bands: views };
}

function placeGoal(input: {
  readonly record: GoalRecord;
  readonly states: GoalStateMap;
  readonly blocks: readonly DependencyEdge[];
  readonly parents: readonly ParentLink[];
  readonly depths: ReadonlyMap<string, number>;
  readonly nowMs: number;
  readonly dueByGoal: ReadonlyMap<string, number>;
  readonly scheduleByGoal: ReadonlyMap<string, string>;
  readonly cycleById: ReadonlyMap<string, WireCycleRow>;
  readonly currentCycleIds: ReadonlySet<string>;
  readonly experiments: DoingExperiments;
}): DoingPlacement {
  const dueMs = input.dueByGoal.get(input.record.id) ?? null;
  const cycleId = input.scheduleByGoal.get(input.record.id);
  const cycle =
    cycleId === undefined ? undefined : input.cycleById.get(cycleId);
  const pastInstantMs = pastInstant(dueMs, cycle);
  const inCurrentCycle =
    cycleId !== undefined && input.currentCycleIds.has(cycleId);
  const depth = input.depths.get(input.record.id) ?? 0;
  const blocked = goalIsBlocked(input.record.id, input.blocks, input.states);
  const closeOut = isCloseOutParent(
    input.record.id,
    input.parents,
    input.states,
    blocked,
    input.record.state,
  );
  const overdue =
    dueMs !== null && dueMs < input.nowMs && !isFinished(input.record.state);

  if (isFinished(input.record.state)) {
    return {
      goal: input.record.id,
      state: input.record.state,
      band: { kind: "past" },
      depth,
      inCurrentCycle,
      overdue: false,
      prominence: "quiet",
      rowKind: "ordinary",
      dueMs,
      pastInstantMs,
    };
  }

  if (input.record.state === "inProgress" && blocked) {
    return {
      goal: input.record.id,
      state: input.record.state,
      band: { kind: "now" },
      depth,
      inCurrentCycle,
      overdue,
      prominence: inCurrentCycle ? "full" : "quiet",
      rowKind: "inProgressBlocked",
      dueMs,
      pastInstantMs,
    };
  }

  if (!blocked) {
    if (closeOut) {
      return placeCloseOut({
        goal: input.record.id,
        state: input.record.state,
        depth,
        inCurrentCycle,
        overdue,
        dueMs,
        pastInstantMs,
        placement: input.experiments.finishedParent,
      });
    }
    return {
      goal: input.record.id,
      state: input.record.state,
      band: { kind: "now" },
      depth,
      inCurrentCycle,
      overdue,
      prominence: inCurrentCycle ? "full" : "quiet",
      rowKind: "ordinary",
      dueMs,
      pastInstantMs,
    };
  }

  if (depth <= 1) {
    return {
      goal: input.record.id,
      state: input.record.state,
      band: { kind: "next" },
      depth: Math.max(depth, 1),
      inCurrentCycle,
      overdue: false,
      prominence: inCurrentCycle ? "full" : "quiet",
      rowKind: "ordinary",
      dueMs,
      pastInstantMs,
    };
  }

  return {
    goal: input.record.id,
    state: input.record.state,
    band: { kind: "further", depth },
    depth,
    inCurrentCycle,
    overdue: false,
    prominence: inCurrentCycle ? "full" : "quiet",
    rowKind: "ordinary",
    dueMs,
    pastInstantMs,
  };
}

function placeCloseOut(input: {
  readonly goal: string;
  readonly state: GoalState;
  readonly depth: number;
  readonly inCurrentCycle: boolean;
  readonly overdue: boolean;
  readonly dueMs: number | null;
  readonly pastInstantMs: number | null;
  readonly placement: FinishedParentPlacement;
}): DoingPlacement {
  const base = {
    goal: input.goal,
    state: input.state,
    depth: input.depth,
    inCurrentCycle: input.inCurrentCycle,
    overdue: input.overdue,
    dueMs: input.dueMs,
    pastInstantMs: input.pastInstantMs,
  };
  if (input.placement === "closeOut") {
    return {
      ...base,
      band: { kind: "now" },
      prominence: input.inCurrentCycle ? "full" : "quiet",
      rowKind: "closeOut",
    };
  }
  if (input.placement === "ordinaryGoal") {
    return {
      ...base,
      band: { kind: "now" },
      prominence: input.inCurrentCycle ? "full" : "quiet",
      rowKind: "ordinary",
    };
  }
  if (input.placement === "behindSignpost") {
    return {
      ...base,
      band: { kind: "now" },
      prominence: "quiet",
      rowKind: "closeOut",
    };
  }
  return {
    ...base,
    band: { kind: "next" },
    prominence: "quiet",
    rowKind: "actionableInNext",
  };
}

function selectPastMembers(input: {
  readonly placements: readonly DoingPlacement[];
  readonly window: PastWindow;
  readonly nowMs: number;
  readonly timeZone: string;
  readonly currentCycles: readonly CurrentCycleRef[];
  readonly tracks: readonly WireTrackRow[];
  readonly shortPastCount: number;
}): {
  readonly inside: readonly DoingPlacement[];
  readonly older: readonly DoingPlacement[];
} {
  const newestFirst = [...input.placements].sort((left, right) => {
    const leftMs = left.pastInstantMs ?? input.nowMs;
    const rightMs = right.pastInstantMs ?? input.nowMs;
    if (leftMs !== rightMs) return rightMs - leftMs;
    return left.goal.localeCompare(right.goal);
  });

  if (input.window === "noCutoff") {
    return { inside: newestFirst, older: [] };
  }

  if (input.window === "shortCount") {
    const inside = newestFirst.slice(0, input.shortPastCount);
    const older = newestFirst.slice(input.shortPastCount);
    return { inside, older };
  }

  if (input.window === "today") {
    const inside = newestFirst.filter((item) => {
      const instant = item.pastInstantMs ?? input.nowMs;
      return sameLocalDay(instant, input.timeZone, input.nowMs);
    });
    const older = newestFirst.filter((item) => !inside.includes(item));
    return { inside, older };
  }

  const windowStart = pastWindowStartMs({
    window: input.window,
    currentCycles: input.currentCycles,
    tracks: input.tracks,
    nowMs: input.nowMs,
  });
  if (windowStart === null) {
    return { inside: newestFirst, older: [] };
  }
  const inside = newestFirst.filter((item) => {
    const instant = item.pastInstantMs ?? input.nowMs;
    return instant >= windowStart && instant <= input.nowMs;
  });
  const older = newestFirst.filter((item) => !inside.includes(item));
  return { inside, older };
}

function pastWindowStartMs(input: {
  readonly window: "thisCycleSoFar" | "thisCycleAndPrevious";
  readonly currentCycles: readonly CurrentCycleRef[];
  readonly tracks: readonly WireTrackRow[];
  readonly nowMs: number;
}): number | null {
  if (input.currentCycles.length === 0) return null;
  let start = Math.min(...input.currentCycles.map((item) => item.startMs));
  if (input.window === "thisCycleSoFar") return start;
  for (const track of input.tracks) {
    const previous = previousCycleOnTrack(track, input.nowMs);
    if (previous === null) continue;
    const previousStart = resolveInstantMs(previous.interval.startTime);
    if (previousStart !== null) start = Math.min(start, previousStart);
  }
  return start;
}

function previousCycleOnTrack(
  track: WireTrackRow,
  nowMs: number,
): WireCycleRow | null {
  let best: WireCycleRow | null = null;
  let bestEnd = Number.NEGATIVE_INFINITY;
  for (const cycle of track.cycles) {
    const end = resolveInstantMs(cycle.interval.endTime);
    if (end === null || end > nowMs) continue;
    if (end > bestEnd) {
      best = cycle;
      bestEnd = end;
    }
  }
  return best;
}

function orderBand(
  rows: readonly DoingPlacement[],
  order: BandOrder,
  bandKind: DoingBandKind,
): readonly DoingPlacement[] {
  const copy = [...rows];
  copy.sort((left, right) => {
    if (order === "manual") return left.goal.localeCompare(right.goal);
    if (order === "fewestSteps") {
      if (left.depth !== right.depth) return left.depth - right.depth;
      return compareDueThenId(left, right);
    }
    if (order === "cycleThenDue") {
      if (left.inCurrentCycle !== right.inCurrentCycle)
        return left.inCurrentCycle ? -1 : 1;
      return compareDueThenId(left, right);
    }
    if (order === "inProgressThenDue") {
      if (bandKind === "now") {
        const leftProgress = left.state === "inProgress" ? 0 : 1;
        const rightProgress = right.state === "inProgress" ? 0 : 1;
        if (leftProgress !== rightProgress) return leftProgress - rightProgress;
      }
      return compareDueThenId(left, right);
    }
    return compareDueThenId(left, right);
  });
  return preferNowProminence(copy, bandKind, order);
}

function preferNowProminence(
  rows: readonly DoingPlacement[],
  bandKind: DoingBandKind,
  order: BandOrder,
): readonly DoingPlacement[] {
  if (bandKind !== "now") return rows;
  if (order === "manual" || order === "fewestSteps") return rows;
  const full = rows.filter((row) => row.prominence === "full");
  const quiet = rows.filter((row) => row.prominence !== "full");
  if (order === "cycleThenDue") return [...full, ...quiet];
  return rows;
}

function compareDueThenId(left: DoingPlacement, right: DoingPlacement): number {
  if (left.dueMs !== null && right.dueMs !== null && left.dueMs !== right.dueMs)
    return left.dueMs - right.dueMs;
  if (left.dueMs !== null && right.dueMs === null) return -1;
  if (left.dueMs === null && right.dueMs !== null) return 1;
  return left.goal.localeCompare(right.goal);
}

function groupByBand(
  rows: readonly DoingPlacement[],
): Map<string, DoingPlacement[]> {
  const groups = new Map<string, DoingPlacement[]>();
  for (const row of rows) {
    const key = bandKey(row.band);
    const existing = groups.get(key);
    if (existing === undefined) groups.set(key, [row]);
    else existing.push(row);
  }
  return groups;
}

function compareBands(left: DoingBandId, right: DoingBandId): number {
  const leftRank = bandRank(left);
  const rightRank = bandRank(right);
  if (leftRank !== rightRank) return leftRank - rightRank;
  if (left.kind === "further" && right.kind === "further")
    return left.depth - right.depth;
  return 0;
}

function bandRank(band: DoingBandId): number {
  if (band.kind === "past") return 0;
  if (band.kind === "now") return 1;
  if (band.kind === "next") return 2;
  return 3;
}

function bandBudgets(input: {
  readonly scale: DetailBudgetScale;
  readonly bands: readonly DoingBandId[];
  readonly viewportHeightPx: number;
  readonly rowHeightPx: number;
}): Map<string, number> {
  const totalRows = Math.max(
    1,
    Math.floor(input.viewportHeightPx / input.rowHeightPx),
  );
  const keys = input.bands.map((band) => bandKey(band));
  const budgets = new Map<string, number>();
  if (keys.length === 0) return budgets;

  if (input.scale === "oneGoalThenSignpost") {
    for (const band of input.bands) {
      const key = bandKey(band);
      if (band.kind === "now") budgets.set(key, Math.max(1, totalRows - 3));
      else budgets.set(key, 1);
    }
    return budgets;
  }

  if (input.scale === "nowFirst") {
    const nowKey = keys.find((key) => key === "now");
    const otherKeys = keys.filter((key) => key !== "now");
    const nowCap = Math.max(1, totalRows - Math.min(2, otherKeys.length));
    if (nowKey !== undefined) budgets.set(nowKey, nowCap);
    const remaining = Math.max(
      0,
      totalRows - (nowKey === undefined ? 0 : nowCap),
    );
    distributeWeighted(
      budgets,
      otherKeys.map((key) => ({
        key,
        weight: distanceWeight(key),
      })),
      remaining,
    );
    return budgets;
  }

  if (input.scale === "thinnerWithDistance") {
    distributeWeighted(
      budgets,
      keys.map((key) => ({ key, weight: distanceWeight(key) })),
      totalRows,
    );
    return budgets;
  }

  distributeWeighted(
    budgets,
    keys.map((key) => ({
      key,
      weight: key === "now" ? 4 : key === "next" ? 2 : key === "past" ? 2 : 1,
    })),
    totalRows,
  );
  return budgets;
}

function distanceWeight(key: string): number {
  if (key === "now") return 4;
  if (key === "next" || key === "past") return 2;
  if (key.startsWith("further:")) {
    const depth = Number(key.slice("further:".length));
    return Math.max(1, 3 - depth);
  }
  return 1;
}

function distributeWeighted(
  budgets: Map<string, number>,
  parts: readonly { readonly key: string; readonly weight: number }[],
  totalRows: number,
): void {
  if (parts.length === 0) return;
  const weightSum = parts.reduce((sum, part) => sum + part.weight, 0);
  if (weightSum <= 0) {
    for (const part of parts) budgets.set(part.key, 0);
    return;
  }
  let assigned = 0;
  const provisional: { key: string; rows: number; frac: number }[] = [];
  for (const part of parts) {
    const exact = (totalRows * part.weight) / weightSum;
    const rows = Math.floor(exact);
    provisional.push({ key: part.key, rows, frac: exact - rows });
    assigned += rows;
  }
  let leftover = totalRows - assigned;
  provisional
    .sort((left, right) => right.frac - left.frac)
    .forEach((item) => {
      if (leftover <= 0) return;
      item.rows += 1;
      leftover -= 1;
    });
  for (const item of provisional) budgets.set(item.key, Math.max(0, item.rows));
}

function splitByBudget(input: {
  readonly rows: readonly DoingPlacement[];
  readonly budget: number;
  readonly expanded: boolean;
  readonly band: DoingBandId;
  readonly olderPast: readonly DoingPlacement[];
}): DoingBandView {
  const prioritized = prioritizeForBudget(input.rows, input.band);
  if (input.expanded) {
    const hidden = input.olderPast;
    return {
      band: input.band,
      shown: prioritized,
      hidden,
      signpost:
        hidden.length === 0
          ? null
          : {
              count: hidden.length,
              label: signpostLabel(input.band, hidden.length),
            },
    };
  }

  const behindSignpostParents = prioritized.filter(
    (row) =>
      input.band.kind === "now" &&
      row.rowKind === "closeOut" &&
      row.prominence === "quiet",
  );
  const primary = prioritized.filter(
    (row) => !behindSignpostParents.includes(row),
  );
  const shown = primary.slice(0, input.budget);
  const overflow = [
    ...primary.slice(input.budget),
    ...behindSignpostParents,
    ...input.olderPast,
  ];
  return {
    band: input.band,
    shown,
    hidden: overflow,
    signpost:
      overflow.length === 0
        ? null
        : {
            count: overflow.length,
            label: signpostLabel(input.band, overflow.length),
          },
  };
}

function prioritizeForBudget(
  rows: readonly DoingPlacement[],
  band: DoingBandId,
): readonly DoingPlacement[] {
  if (band.kind !== "now") return rows;
  const full = rows.filter((row) => row.prominence === "full");
  const stressed = rows.filter(
    (row) =>
      row.prominence !== "full" &&
      (row.overdue || row.rowKind === "inProgressBlocked"),
  );
  const rest = rows.filter(
    (row) => !full.includes(row) && !stressed.includes(row),
  );
  return [...full, ...stressed, ...rest];
}

function signpostLabel(band: DoingBandId, count: number): string {
  if (band.kind === "now") return nowSignpostLabel(count);
  if (band.kind === "past") return pastSignpostLabel(count);
  return `${String(count)} further downstream`;
}

function nowSignpostLabel(count: number): string {
  return `${String(count)} more you could start`;
}

function pastSignpostLabel(count: number): string {
  return `${String(count)} older`;
}

export function findCurrentCycles(
  tracks: readonly WireTrackRow[],
  nowMs: number,
): readonly CurrentCycleRef[] {
  const found: CurrentCycleRef[] = [];
  for (const track of tracks) {
    for (const cycle of track.cycles) {
      if (!cycleContainsInstant(cycle.interval, nowMs)) continue;
      const startMs = resolveInstantMs(cycle.interval.startTime);
      const endMs = resolveInstantMs(cycle.interval.endTime);
      if (startMs === null || endMs === null) continue;
      found.push({
        track: track.track,
        cycle: cycle.cycle,
        startMs,
        endMs,
      });
    }
  }
  return found;
}

export function dependencyDepths(
  goals: ReadonlyMap<string, GoalRecord>,
  blocks: readonly DependencyEdge[],
  states: GoalStateMap,
): Map<string, number> {
  const depths = new Map<string, number>();
  for (const id of goals.keys()) depths.set(id, 0);
  let guard = 0;
  let changed = true;
  while (changed && guard < goals.size + 2) {
    changed = false;
    guard += 1;
    for (const id of goals.keys()) {
      if (!goalIsBlocked(id, blocks, states)) {
        if (depths.get(id) !== 0) {
          depths.set(id, 0);
          changed = true;
        }
        continue;
      }
      let maxBlocker = 0;
      for (const edge of blocks) {
        if (edge.blocked !== id) continue;
        const blockerState = states.get(edge.blocker);
        if (blockerState !== undefined && isFinished(blockerState)) continue;
        maxBlocker = Math.max(maxBlocker, depths.get(edge.blocker) ?? 0);
      }
      const next = 1 + maxBlocker;
      if (depths.get(id) !== next) {
        depths.set(id, next);
        changed = true;
      }
    }
  }
  return depths;
}

function isCloseOutParent(
  goal: string,
  parents: readonly ParentLink[],
  states: GoalStateMap,
  blocked: boolean,
  state: GoalState,
): boolean {
  if (blocked || isFinished(state)) return false;
  const children = parents.filter((link) => link.parent === goal);
  if (children.length === 0) return false;
  return children.every((link) => {
    const childState = states.get(link.child);
    return childState !== undefined && isFinished(childState);
  });
}

function pastInstant(
  dueMs: number | null,
  cycle: WireCycleRow | undefined,
): number | null {
  if (dueMs !== null) return dueMs;
  if (cycle === undefined) return null;
  return resolveInstantMs(cycle.interval.startTime);
}

function goalStateMap(goals: ReadonlyMap<string, GoalRecord>): GoalStateMap {
  const states = new Map<string, GoalState>();
  for (const [id, record] of goals) states.set(id, record.state);
  return states;
}

function dueMap(dues: readonly DueRow[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const row of dues) {
    const ms = resolveInstantMs(row.due);
    if (ms !== null) map.set(row.goal, ms);
  }
  return map;
}

function scheduleMap(
  schedule: readonly SchedulePlacement[],
): Map<string, string> {
  const map = new Map<string, string>();
  for (const row of schedule) map.set(row.goal, row.cycle);
  return map;
}

function cycleIndex(
  tracks: readonly WireTrackRow[],
): Map<string, WireCycleRow> {
  const map = new Map<string, WireCycleRow>();
  for (const track of tracks) {
    for (const cycle of track.cycles) map.set(cycle.cycle, cycle);
  }
  return map;
}
