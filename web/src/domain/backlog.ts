import { match } from "ts-pattern";
import type { WireDateTime } from "./datetime.ts";
import {
  addDependencyEdge,
  type DependencyEdge,
  edgesWithoutGoal,
  removeDependencyEdge,
} from "./dependencies.ts";
import {
  applyRemoveGoal,
  applySetGoal,
  applySetState,
  type GoalRecord,
  type GoalState,
} from "./goals.ts";
import {
  type ParentLink,
  parentsWithoutEdge,
  parentsWithoutGoal,
  setParentLink,
  unsetParentLink,
} from "./parents.ts";
import {
  type CycleRemark,
  type ReviewPlanNotes,
  withAppendedRemark,
  withCycleOutcome,
  withFinishedCycle,
  withGoalOutcome,
  withoutCycleNotes,
  withoutGoalOutcome,
  withRemarkRemoved,
  withUnfinishedCycle,
} from "./review.ts";
import {
  clearDueForGoal,
  clearScheduleForCycle,
  clearScheduleForGoal,
  type DueRow,
  type SchedulePlacement,
  setDueRow,
  setSchedulePlacement,
  unsetDueRow,
  unsetSchedulePlacement,
} from "./schedule.ts";
import {
  addCycleRow,
  addTrackRow,
  type CycleInterval,
  moveCycleRow,
  moveTrackRow,
  removeCycleRow,
  removeTrackRow,
  setCycleIntervalRow,
  type WireTrackRow,
} from "./tracks.ts";

export interface BacklogData {
  readonly goals: ReadonlyMap<string, GoalRecord>;
  readonly blocks: readonly DependencyEdge[];
  readonly parents: readonly ParentLink[];
  readonly tracks: readonly WireTrackRow[];
  readonly schedule: readonly SchedulePlacement[];
  readonly dues: readonly DueRow[];
  readonly notes: ReviewPlanNotes;
}

export type BacklogMutation =
  | {
      readonly kind: "setGoal";
      readonly goal: string;
      readonly title: string;
      readonly description: string;
    }
  | {
      readonly kind: "setState";
      readonly goal: string;
      readonly state: GoalState;
    }
  | { readonly kind: "removeGoal"; readonly goal: string }
  | {
      readonly kind: "addDependencyEdge";
      readonly edge: DependencyEdge;
    }
  | {
      readonly kind: "removeDependencyEdge";
      readonly edge: DependencyEdge;
    }
  | {
      readonly kind: "setParent";
      readonly link: ParentLink;
    }
  | { readonly kind: "unsetParent"; readonly goal: string }
  | {
      readonly kind: "addTrack";
      readonly track: string;
      readonly index: number;
    }
  | { readonly kind: "removeTrack"; readonly track: string }
  | {
      readonly kind: "moveTrack";
      readonly track: string;
      readonly index: number;
    }
  | {
      readonly kind: "addCycle";
      readonly track: string;
      readonly cycle: string;
      readonly interval: CycleInterval;
    }
  | { readonly kind: "removeCycle"; readonly cycle: string }
  | {
      readonly kind: "setCycleInterval";
      readonly cycle: string;
      readonly interval: CycleInterval;
    }
  | {
      readonly kind: "moveCycle";
      readonly cycle: string;
      readonly track: string;
    }
  | {
      readonly kind: "setSchedule";
      readonly placement: SchedulePlacement;
    }
  | { readonly kind: "unsetSchedule"; readonly goal: string }
  | {
      readonly kind: "setDue";
      readonly goal: string;
      readonly due: WireDateTime;
    }
  | { readonly kind: "unsetDue"; readonly goal: string }
  | {
      readonly kind: "setCycleOutcome";
      readonly cycle: string;
      readonly outcome: string;
    }
  | {
      readonly kind: "setGoalOutcome";
      readonly goal: string;
      readonly outcome: string;
    }
  | {
      readonly kind: "appendCycleRemark";
      readonly cycle: string;
      readonly remark: CycleRemark;
    }
  | {
      readonly kind: "removeCycleRemark";
      readonly cycle: string;
      readonly remark: CycleRemark;
    }
  | { readonly kind: "finishCycle"; readonly cycle: string }
  | { readonly kind: "unfinishCycle"; readonly cycle: string }
  | { readonly kind: "bulk"; readonly commands: readonly BacklogMutation[] };

export function applyBacklogMutation(
  data: BacklogData,
  mutation: BacklogMutation,
): BacklogData {
  return match(mutation)
    .with({ kind: "setGoal" }, (setGoal) => ({
      ...data,
      goals: applySetGoal(data.goals, setGoal),
    }))
    .with({ kind: "setState" }, (setState) => ({
      ...data,
      goals: applySetState(data.goals, setState),
    }))
    .with({ kind: "removeGoal" }, (remove) => ({
      ...data,
      goals: applyRemoveGoal(data.goals, remove.goal),
      blocks: edgesWithoutGoal(data.blocks, remove.goal),
      parents: parentsWithoutGoal(data.parents, remove.goal),
      schedule: clearScheduleForGoal(data.schedule, remove.goal),
      dues: clearDueForGoal(data.dues, remove.goal),
      notes: withoutGoalOutcome(data.notes, remove.goal),
    }))
    .with({ kind: "addDependencyEdge" }, (add) => ({
      ...data,
      blocks: addDependencyEdge(data.blocks, add.edge),
    }))
    .with({ kind: "removeDependencyEdge" }, (remove) => ({
      ...data,
      blocks: removeDependencyEdge(data.blocks, remove.edge),
      parents: parentsWithoutEdge(data.parents, remove.edge),
    }))
    .with({ kind: "setParent" }, (setParent) => {
      const edge = {
        blocker: setParent.link.child,
        blocked: setParent.link.parent,
      };
      return {
        ...data,
        blocks: addDependencyEdge(data.blocks, edge),
        parents: setParentLink(data.parents, setParent.link),
      };
    })
    .with({ kind: "unsetParent" }, (unset) => ({
      ...data,
      parents: unsetParentLink(data.parents, unset.goal),
    }))
    .with({ kind: "addTrack" }, (add) => ({
      ...data,
      tracks: addTrackRow(data.tracks, add.track, add.index),
    }))
    .with({ kind: "removeTrack" }, (remove) => ({
      ...data,
      tracks: removeTrackRow(data.tracks, remove.track),
    }))
    .with({ kind: "moveTrack" }, (move) => ({
      ...data,
      tracks: moveTrackRow(data.tracks, move.track, move.index),
    }))
    .with({ kind: "addCycle" }, (add) => ({
      ...data,
      tracks: addCycleRow(data.tracks, add.track, add.cycle, add.interval),
    }))
    .with({ kind: "removeCycle" }, (remove) => ({
      ...data,
      tracks: removeCycleRow(data.tracks, remove.cycle),
      schedule: clearScheduleForCycle(data.schedule, remove.cycle),
      notes: withoutCycleNotes(data.notes, remove.cycle),
    }))
    .with({ kind: "setCycleInterval" }, (setInterval) => ({
      ...data,
      tracks: setCycleIntervalRow(
        data.tracks,
        setInterval.cycle,
        setInterval.interval,
      ),
    }))
    .with({ kind: "moveCycle" }, (move) => ({
      ...data,
      tracks: moveCycleRow(data.tracks, move.cycle, move.track),
    }))
    .with({ kind: "setSchedule" }, (set) => ({
      ...data,
      schedule: setSchedulePlacement(data.schedule, set.placement),
    }))
    .with({ kind: "unsetSchedule" }, (unset) => ({
      ...data,
      schedule: unsetSchedulePlacement(data.schedule, unset.goal),
    }))
    .with({ kind: "setDue" }, (set) => ({
      ...data,
      dues: setDueRow(data.dues, set.goal, set.due),
    }))
    .with({ kind: "unsetDue" }, (unset) => ({
      ...data,
      dues: unsetDueRow(data.dues, unset.goal),
    }))
    .with({ kind: "setCycleOutcome" }, (set) => ({
      ...data,
      notes: withCycleOutcome(data.notes, set.cycle, set.outcome),
    }))
    .with({ kind: "setGoalOutcome" }, (set) => ({
      ...data,
      notes: withGoalOutcome(data.notes, set.goal, set.outcome),
    }))
    .with({ kind: "appendCycleRemark" }, (append) => ({
      ...data,
      notes: withAppendedRemark(data.notes, append.cycle, append.remark),
    }))
    .with({ kind: "removeCycleRemark" }, (remove) => ({
      ...data,
      notes: withRemarkRemoved(data.notes, remove.cycle, remove.remark),
    }))
    .with({ kind: "finishCycle" }, (finish) => ({
      ...data,
      notes: withFinishedCycle(data.notes, finish.cycle),
    }))
    .with({ kind: "unfinishCycle" }, (unfinish) => ({
      ...data,
      notes: withUnfinishedCycle(data.notes, unfinish.cycle),
    }))
    .with({ kind: "bulk" }, (bulk) => {
      let next = data;
      for (const command of bulk.commands) {
        if (command.kind === "bulk") return data;
        next = applyBacklogMutation(next, command);
      }
      return next;
    })
    .exhaustive();
}

export function puntMutations(input: {
  readonly deferredGoal: string;
  readonly deferredTitle: string;
  readonly deferredDescription: string;
  readonly link: {
    readonly kind: "dependency";
    readonly edge: DependencyEdge;
  } | null;
  readonly placement: SchedulePlacement | null;
  readonly due: WireDateTime | null;
  readonly cancelGoal: string;
}): readonly BacklogMutation[] {
  const steps: BacklogMutation[] = [
    {
      kind: "setGoal",
      goal: input.deferredGoal,
      title: input.deferredTitle,
      description: input.deferredDescription,
    },
  ];
  if (input.link !== null) {
    steps.push({ kind: "addDependencyEdge", edge: input.link.edge });
  }
  if (input.placement !== null) {
    steps.push({ kind: "setSchedule", placement: input.placement });
  }
  if (input.due !== null) {
    steps.push({
      kind: "setDue",
      goal: input.deferredGoal,
      due: input.due,
    });
  }
  steps.push({
    kind: "setState",
    goal: input.cancelGoal,
    state: "cancelled",
  });
  return steps;
}
