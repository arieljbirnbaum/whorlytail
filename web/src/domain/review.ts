import { z } from "zod";
import { resolveInstantMs } from "./datetime.ts";
import { type GoalRecord, type GoalState, isFinished } from "./goals.ts";
import { type ParentLink, parentOf } from "./parents.ts";
import type { SchedulePlacement } from "./schedule.ts";
import type { WireCycleRow, WireTrackRow } from "./tracks.ts";

export const cycleRemarkSchema = z.strictObject({
  atMs: z.number().int(),
  text: z.string(),
});

export type CycleRemark = z.infer<typeof cycleRemarkSchema>;

export const cycleReviewRowSchema = z.strictObject({
  cycle: z.string(),
  outcome: z.string(),
  remarks: z.array(cycleRemarkSchema),
  finished: z.boolean(),
});

export const cycleReviewRowListSchema = z.array(cycleReviewRowSchema);

export type CycleReviewRow = z.infer<typeof cycleReviewRowSchema>;

export const goalOutcomeRowSchema = z.strictObject({
  goal: z.string(),
  outcome: z.string(),
});

export const goalOutcomeRowListSchema = z.array(goalOutcomeRowSchema);

export type GoalOutcomeRow = z.infer<typeof goalOutcomeRowSchema>;

export type ReviewCycleNotes = {
  readonly outcome: string;
  readonly remarks: readonly CycleRemark[];
  readonly finished: boolean;
};

export type ReviewPlanNotes = {
  readonly cycles: ReadonlyMap<string, ReviewCycleNotes>;
  readonly goalOutcomes: ReadonlyMap<string, string>;
};

export type ReviewBucketGoal = {
  readonly goal: GoalRecord;
  readonly kind: "finished" | "unfinished";
};

export type ReviewCycleMeta = {
  readonly track: string;
  readonly cycle: WireCycleRow;
  readonly startMs: number | null;
  readonly endMs: number | null;
};

export function emptyReviewPlanNotes(): ReviewPlanNotes {
  return {
    cycles: new Map(),
    goalOutcomes: new Map(),
  };
}

export function reviewNotesFromRows(input: {
  readonly cycleReviews: readonly CycleReviewRow[];
  readonly goalOutcomes: readonly GoalOutcomeRow[];
}): ReviewPlanNotes {
  const cycles = new Map<string, ReviewCycleNotes>();
  for (const row of input.cycleReviews) {
    cycles.set(row.cycle, {
      outcome: row.outcome,
      remarks: row.remarks,
      finished: row.finished,
    });
  }
  const goalOutcomes = new Map<string, string>();
  for (const row of input.goalOutcomes) {
    goalOutcomes.set(row.goal, row.outcome);
  }
  return { cycles, goalOutcomes };
}

export function cycleReviewRows(
  notes: ReviewPlanNotes,
): readonly CycleReviewRow[] {
  return [...notes.cycles.entries()].map(([cycle, row]) => ({
    cycle,
    outcome: row.outcome,
    remarks: [...row.remarks],
    finished: row.finished,
  }));
}

export function goalOutcomeRows(
  notes: ReviewPlanNotes,
): readonly GoalOutcomeRow[] {
  return [...notes.goalOutcomes.entries()].map(([goal, outcome]) => ({
    goal,
    outcome,
  }));
}

export function replaceRemarkInList(input: {
  readonly remarks: readonly CycleRemark[];
  readonly previous: CycleRemark;
  readonly text: string;
}): readonly CycleRemark[] | null {
  const trimmed = input.text.trim();
  if (trimmed.length === 0) return null;
  let index = -1;
  for (let at = input.remarks.length - 1; at >= 0; at -= 1) {
    const current = input.remarks[at];
    if (current === undefined) continue;
    if (
      current.atMs === input.previous.atMs &&
      current.text === input.previous.text
    ) {
      index = at;
      break;
    }
  }
  if (index < 0) return null;
  return input.remarks.map((remark, at) =>
    at === index ? { atMs: input.previous.atMs, text: trimmed } : remark,
  );
}

export function cycleNotesOf(
  notes: ReviewPlanNotes,
  cycle: string,
): ReviewCycleNotes {
  const existing = notes.cycles.get(cycle);
  if (existing !== undefined) return existing;
  return { outcome: "", remarks: [], finished: false };
}

export function goalOutcomeOf(notes: ReviewPlanNotes, goal: string): string {
  const existing = notes.goalOutcomes.get(goal);
  return existing === undefined ? "" : existing;
}

export function withCycleOutcome(
  notes: ReviewPlanNotes,
  cycle: string,
  outcome: string,
): ReviewPlanNotes {
  const prior = cycleNotesOf(notes, cycle);
  if (prior.outcome === outcome) return notes;
  const cycles = new Map(notes.cycles);
  cycles.set(cycle, {
    outcome,
    remarks: prior.remarks,
    finished: prior.finished,
  });
  return { cycles, goalOutcomes: notes.goalOutcomes };
}

export function withGoalOutcome(
  notes: ReviewPlanNotes,
  goal: string,
  outcome: string,
): ReviewPlanNotes {
  const prior = notes.goalOutcomes.get(goal);
  if (prior === outcome) return notes;
  if (prior === undefined && outcome.length === 0) return notes;
  const goalOutcomes = new Map(notes.goalOutcomes);
  if (outcome.length === 0) goalOutcomes.delete(goal);
  else goalOutcomes.set(goal, outcome);
  return { cycles: notes.cycles, goalOutcomes };
}

export function withAppendedRemark(
  notes: ReviewPlanNotes,
  cycle: string,
  remark: CycleRemark,
): ReviewPlanNotes {
  const prior = cycleNotesOf(notes, cycle);
  const cycles = new Map(notes.cycles);
  cycles.set(cycle, {
    outcome: prior.outcome,
    remarks: [...prior.remarks, remark],
    finished: prior.finished,
  });
  return { cycles, goalOutcomes: notes.goalOutcomes };
}

export function withFinishedCycle(
  notes: ReviewPlanNotes,
  cycle: string,
): ReviewPlanNotes {
  const prior = cycleNotesOf(notes, cycle);
  if (prior.finished) return notes;
  const cycles = new Map(notes.cycles);
  cycles.set(cycle, {
    outcome: prior.outcome,
    remarks: prior.remarks,
    finished: true,
  });
  return { cycles, goalOutcomes: notes.goalOutcomes };
}

export function withUnfinishedCycle(
  notes: ReviewPlanNotes,
  cycle: string,
): ReviewPlanNotes {
  const prior = cycleNotesOf(notes, cycle);
  if (!prior.finished) return notes;
  const cycles = new Map(notes.cycles);
  cycles.set(cycle, {
    outcome: prior.outcome,
    remarks: prior.remarks,
    finished: false,
  });
  return { cycles, goalOutcomes: notes.goalOutcomes };
}

export function withoutCycleNotes(
  notes: ReviewPlanNotes,
  cycle: string,
): ReviewPlanNotes {
  if (!notes.cycles.has(cycle)) return notes;
  const cycles = new Map(notes.cycles);
  cycles.delete(cycle);
  return { cycles, goalOutcomes: notes.goalOutcomes };
}

export function withoutGoalOutcome(
  notes: ReviewPlanNotes,
  goal: string,
): ReviewPlanNotes {
  if (!notes.goalOutcomes.has(goal)) return notes;
  const goalOutcomes = new Map(notes.goalOutcomes);
  goalOutcomes.delete(goal);
  return { cycles: notes.cycles, goalOutcomes };
}

export function withRemarkRemoved(
  notes: ReviewPlanNotes,
  cycle: string,
  remark: CycleRemark,
): ReviewPlanNotes {
  const prior = cycleNotesOf(notes, cycle);
  const index = lastRemarkIndex(prior.remarks, remark);
  if (index < 0) return notes;
  const remarks = prior.remarks.filter((_, at) => at !== index);
  const cycles = new Map(notes.cycles);
  cycles.set(cycle, {
    outcome: prior.outcome,
    remarks,
    finished: prior.finished,
  });
  return { cycles, goalOutcomes: notes.goalOutcomes };
}

function lastRemarkIndex(
  remarks: readonly CycleRemark[],
  remark: CycleRemark,
): number {
  for (let index = remarks.length - 1; index >= 0; index -= 1) {
    const current = remarks[index];
    if (current === undefined) continue;
    if (current.atMs === remark.atMs && current.text === remark.text) {
      return index;
    }
  }
  return -1;
}

export function finishedCycleIds(notes: ReviewPlanNotes): ReadonlySet<string> {
  const ids = new Set<string>();
  for (const [cycle, row] of notes.cycles) {
    if (row.finished) ids.add(cycle);
  }
  return ids;
}

export function occupantsForCycle(input: {
  readonly cycle: string;
  readonly schedule: readonly SchedulePlacement[];
  readonly goals: ReadonlyMap<string, GoalRecord>;
}): readonly GoalRecord[] {
  const rows: GoalRecord[] = [];
  for (const placement of input.schedule) {
    if (placement.cycle !== input.cycle) continue;
    const goal = input.goals.get(placement.goal);
    if (goal !== undefined) rows.push(goal);
  }
  return rows;
}

export type ReviewOccupantLine = {
  readonly goal: GoalRecord;
  readonly depth: number;
};

export function reviewOccupantLines(input: {
  readonly occupants: readonly GoalRecord[];
  readonly parents: readonly ParentLink[];
}): readonly ReviewOccupantLine[] {
  const occupantIds = new Set(input.occupants.map((goal) => goal.id));
  const children = new Map<string, GoalRecord[]>();
  for (const goal of input.occupants) {
    const parent = parentOf(goal.id, input.parents);
    if (parent === null || !occupantIds.has(parent)) continue;
    const siblings = children.get(parent);
    if (siblings === undefined) children.set(parent, [goal]);
    else siblings.push(goal);
  }
  const roots = input.occupants.filter((goal) => {
    const parent = parentOf(goal.id, input.parents);
    return parent === null || !occupantIds.has(parent);
  });
  const lines: ReviewOccupantLine[] = [];
  const visited = new Set<string>();
  const visit = (goal: GoalRecord, depth: number): void => {
    if (visited.has(goal.id)) return;
    visited.add(goal.id);
    lines.push({ goal, depth });
    const nested = children.get(goal.id);
    if (nested === undefined) return;
    for (const child of nested) visit(child, depth + 1);
  };
  for (const root of roots) visit(root, 0);
  return lines;
}

export function reviewBuckets(occupants: readonly GoalRecord[]): {
  readonly unfinished: readonly GoalRecord[];
  readonly finished: readonly GoalRecord[];
} {
  const unfinished: GoalRecord[] = [];
  const finishedCompleted: GoalRecord[] = [];
  const finishedCancelled: GoalRecord[] = [];
  for (const goal of occupants) {
    if (goal.state === "inProgress") unfinished.push(goal);
    else if (goal.state === "needsAction") unfinished.push(goal);
    else if (goal.state === "completed") finishedCompleted.push(goal);
    else finishedCancelled.push(goal);
  }
  unfinished.sort((left, right) => {
    const stateOrder =
      unfinishedStateOrder(left.state) - unfinishedStateOrder(right.state);
    if (stateOrder !== 0) return stateOrder;
    return left.title.localeCompare(right.title);
  });
  finishedCompleted.sort((left, right) =>
    left.title.localeCompare(right.title),
  );
  finishedCancelled.sort((left, right) =>
    left.title.localeCompare(right.title),
  );
  return {
    unfinished,
    finished: [...finishedCompleted, ...finishedCancelled],
  };
}

export function unfinishedCount(occupants: readonly GoalRecord[]): number {
  let count = 0;
  for (const goal of occupants) {
    if (!isFinished(goal.state)) count += 1;
  }
  return count;
}

export function canFinishCycle(input: {
  readonly outcome: string;
  readonly unfinishedCount: number;
  readonly alreadyFinished: boolean;
}): boolean {
  if (input.alreadyFinished) return false;
  if (input.unfinishedCount > 0) return false;
  return input.outcome.trim().length > 0;
}

export function findCycleMeta(input: {
  readonly tracks: readonly WireTrackRow[];
  readonly cycle: string;
}): ReviewCycleMeta | null {
  for (const track of input.tracks) {
    for (const cycle of track.cycles) {
      if (cycle.cycle !== input.cycle) continue;
      return {
        track: track.track,
        cycle,
        startMs: resolveInstantMs(cycle.interval.startTime),
        endMs: resolveInstantMs(cycle.interval.endTime),
      };
    }
  }
  return null;
}

function unfinishedStateOrder(state: GoalState): number {
  if (state === "inProgress") return 0;
  if (state === "needsAction") return 1;
  return 2;
}
