import { instantMs } from "../domain/time.ts";
import type {
  CycleReview,
  CycleRow,
  Goal,
  SchedulePlacement,
} from "../domain/types.ts";

export type FocusLane = "finished" | "unfinished" | "now" | "next" | "later";

export type FocusItem = {
  readonly goal: Goal;
  readonly plan: string;
  readonly cycle: CycleRow;
  readonly track: string;
};

export type FocusLaneGroup = {
  readonly lane: FocusLane;
  readonly cycle: CycleRow;
  readonly plan: string;
  readonly track: string;
  readonly items: readonly FocusItem[];
};

export type FocusBoard = {
  readonly groups: readonly FocusLaneGroup[];
  readonly empty: boolean;
  readonly anchor: FocusLane | null;
};

export type FocusCycleInput = {
  readonly cycle: CycleRow;
  readonly plan: string;
  readonly track: string;
  readonly review: CycleReview | undefined;
};

const LANE_ORDER: readonly FocusLane[] = [
  "finished",
  "unfinished",
  "now",
  "next",
  "later",
];

function isSettled(goal: Goal): boolean {
  return goal.state === "completed" || goal.state === "cancelled";
}

function cycleWindow(
  cycle: CycleRow,
  nowMs: number,
): "past" | "now" | "future" {
  const startMs = instantMs(cycle.interval.startTime);
  const endMs = instantMs(cycle.interval.endTime);
  if (endMs <= nowMs) {
    return "past";
  }
  if (startMs > nowMs) {
    return "future";
  }
  return "now";
}

export function cycleIsUnfinished(
  cycle: CycleRow,
  goals: readonly Goal[],
  review: CycleReview | undefined,
  nowMs: number,
): boolean {
  if (cycleWindow(cycle, nowMs) !== "past") {
    return false;
  }
  if (review?.finished === true) {
    return goals.some((goal) => !isSettled(goal));
  }
  return goals.length === 0 ? true : goals.some((goal) => !isSettled(goal));
}

export function initialAnchor(board: FocusBoard): FocusLane | null {
  if (board.groups.some((group) => group.lane === "unfinished")) {
    return "unfinished";
  }
  if (board.groups.some((group) => group.lane === "now")) {
    return "now";
  }
  if (board.groups.some((group) => group.lane === "next")) {
    return "next";
  }
  if (board.groups.some((group) => group.lane === "later")) {
    return "later";
  }
  return null;
}

export function buildFocusBoard(
  cycles: readonly FocusCycleInput[],
  goalsById: ReadonlyMap<string, Goal>,
  schedule: readonly SchedulePlacement[],
  nowMs: number,
): FocusBoard {
  const goalsByCycle = new Map<string, Goal[]>();
  for (const placement of schedule) {
    const goal = goalsById.get(placement.goal);
    if (goal === undefined) {
      continue;
    }
    const existing = goalsByCycle.get(placement.cycle);
    if (existing === undefined) {
      goalsByCycle.set(placement.cycle, [goal]);
    } else {
      existing.push(goal);
    }
  }

  const futureStarts = cycles
    .filter((entry) => cycleWindow(entry.cycle, nowMs) === "future")
    .map((entry) => instantMs(entry.cycle.interval.startTime));
  const nextStart =
    futureStarts.length === 0 ? null : Math.min(...futureStarts);

  const groups: FocusLaneGroup[] = [];
  for (const entry of cycles) {
    const goals = goalsByCycle.get(entry.cycle.cycle) ?? [];
    if (goals.length === 0) {
      continue;
    }
    const window = cycleWindow(entry.cycle, nowMs);
    if (window === "past") {
      const unfinished = cycleIsUnfinished(
        entry.cycle,
        goals,
        entry.review,
        nowMs,
      );
      const finishedItems = goals.filter(isSettled);
      const unfinishedItems = goals.filter((goal) => !isSettled(goal));
      if (finishedItems.length > 0) {
        groups.push({
          lane: "finished",
          cycle: entry.cycle,
          plan: entry.plan,
          track: entry.track,
          items: finishedItems.map((goal) => ({
            goal,
            plan: entry.plan,
            cycle: entry.cycle,
            track: entry.track,
          })),
        });
      }
      if (unfinished && unfinishedItems.length > 0) {
        groups.push({
          lane: "unfinished",
          cycle: entry.cycle,
          plan: entry.plan,
          track: entry.track,
          items: unfinishedItems.map((goal) => ({
            goal,
            plan: entry.plan,
            cycle: entry.cycle,
            track: entry.track,
          })),
        });
      }
      continue;
    }
    const lane: FocusLane =
      window === "now"
        ? "now"
        : nextStart !== null &&
            instantMs(entry.cycle.interval.startTime) === nextStart
          ? "next"
          : "later";
    groups.push({
      lane,
      cycle: entry.cycle,
      plan: entry.plan,
      track: entry.track,
      items: goals.map((goal) => ({
        goal,
        plan: entry.plan,
        cycle: entry.cycle,
        track: entry.track,
      })),
    });
  }

  groups.sort((left, right) => {
    const laneDelta =
      LANE_ORDER.indexOf(left.lane) - LANE_ORDER.indexOf(right.lane);
    if (laneDelta !== 0) {
      return laneDelta;
    }
    return (
      instantMs(left.cycle.interval.startTime) -
      instantMs(right.cycle.interval.startTime)
    );
  });

  const board: FocusBoard = {
    groups,
    empty: groups.length === 0,
    anchor: null,
  };
  return { ...board, anchor: initialAnchor(board) };
}

export function unfinishedCycleIds(
  cycles: readonly FocusCycleInput[],
  goalsById: ReadonlyMap<string, Goal>,
  schedule: readonly SchedulePlacement[],
  nowMs: number,
): ReadonlySet<string> {
  const goalsByCycle = new Map<string, Goal[]>();
  for (const placement of schedule) {
    const goal = goalsById.get(placement.goal);
    if (goal === undefined) {
      continue;
    }
    const existing = goalsByCycle.get(placement.cycle);
    if (existing === undefined) {
      goalsByCycle.set(placement.cycle, [goal]);
    } else {
      existing.push(goal);
    }
  }
  const ids = new Set<string>();
  for (const entry of cycles) {
    if (
      cycleIsUnfinished(
        entry.cycle,
        goalsByCycle.get(entry.cycle.cycle) ?? [],
        entry.review,
        nowMs,
      )
    ) {
      ids.add(entry.cycle.cycle);
    }
  }
  return ids;
}
