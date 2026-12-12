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
  | { readonly kind: "bulk"; readonly commands: readonly BacklogMutation[] };

export function applyBacklogMutation(
  data: BacklogData,
  mutation: BacklogMutation,
): BacklogData {
  return match(mutation)
    .with({ kind: "setGoal" }, (setGoal) => ({
      goals: applySetGoal(data.goals, setGoal),
      blocks: data.blocks,
      parents: data.parents,
      tracks: data.tracks,
      schedule: data.schedule,
      dues: data.dues,
    }))
    .with({ kind: "setState" }, (setState) => ({
      goals: applySetState(data.goals, setState),
      blocks: data.blocks,
      parents: data.parents,
      tracks: data.tracks,
      schedule: data.schedule,
      dues: data.dues,
    }))
    .with({ kind: "removeGoal" }, (remove) => ({
      goals: applyRemoveGoal(data.goals, remove.goal),
      blocks: edgesWithoutGoal(data.blocks, remove.goal),
      parents: parentsWithoutGoal(data.parents, remove.goal),
      tracks: data.tracks,
      schedule: clearScheduleForGoal(data.schedule, remove.goal),
      dues: clearDueForGoal(data.dues, remove.goal),
    }))
    .with({ kind: "addDependencyEdge" }, (add) => ({
      goals: data.goals,
      blocks: addDependencyEdge(data.blocks, add.edge),
      parents: data.parents,
      tracks: data.tracks,
      schedule: data.schedule,
      dues: data.dues,
    }))
    .with({ kind: "removeDependencyEdge" }, (remove) => ({
      goals: data.goals,
      blocks: removeDependencyEdge(data.blocks, remove.edge),
      parents: parentsWithoutEdge(data.parents, remove.edge),
      tracks: data.tracks,
      schedule: data.schedule,
      dues: data.dues,
    }))
    .with({ kind: "setParent" }, (setParent) => {
      const edge = {
        blocker: setParent.link.child,
        blocked: setParent.link.parent,
      };
      return {
        goals: data.goals,
        blocks: addDependencyEdge(data.blocks, edge),
        parents: setParentLink(data.parents, setParent.link),
        tracks: data.tracks,
        schedule: data.schedule,
        dues: data.dues,
      };
    })
    .with({ kind: "unsetParent" }, (unset) => ({
      goals: data.goals,
      blocks: data.blocks,
      parents: unsetParentLink(data.parents, unset.goal),
      tracks: data.tracks,
      schedule: data.schedule,
      dues: data.dues,
    }))
    .with({ kind: "addTrack" }, (add) => ({
      goals: data.goals,
      blocks: data.blocks,
      parents: data.parents,
      tracks: addTrackRow(data.tracks, add.track, add.index),
      schedule: data.schedule,
      dues: data.dues,
    }))
    .with({ kind: "removeTrack" }, (remove) => ({
      goals: data.goals,
      blocks: data.blocks,
      parents: data.parents,
      tracks: removeTrackRow(data.tracks, remove.track),
      schedule: data.schedule,
      dues: data.dues,
    }))
    .with({ kind: "moveTrack" }, (move) => ({
      goals: data.goals,
      blocks: data.blocks,
      parents: data.parents,
      tracks: moveTrackRow(data.tracks, move.track, move.index),
      schedule: data.schedule,
      dues: data.dues,
    }))
    .with({ kind: "addCycle" }, (add) => ({
      goals: data.goals,
      blocks: data.blocks,
      parents: data.parents,
      tracks: addCycleRow(data.tracks, add.track, add.cycle, add.interval),
      schedule: data.schedule,
      dues: data.dues,
    }))
    .with({ kind: "removeCycle" }, (remove) => ({
      goals: data.goals,
      blocks: data.blocks,
      parents: data.parents,
      tracks: removeCycleRow(data.tracks, remove.cycle),
      schedule: clearScheduleForCycle(data.schedule, remove.cycle),
      dues: data.dues,
    }))
    .with({ kind: "setCycleInterval" }, (setInterval) => ({
      goals: data.goals,
      blocks: data.blocks,
      parents: data.parents,
      tracks: setCycleIntervalRow(
        data.tracks,
        setInterval.cycle,
        setInterval.interval,
      ),
      schedule: data.schedule,
      dues: data.dues,
    }))
    .with({ kind: "moveCycle" }, (move) => ({
      goals: data.goals,
      blocks: data.blocks,
      parents: data.parents,
      tracks: moveCycleRow(data.tracks, move.cycle, move.track),
      schedule: data.schedule,
      dues: data.dues,
    }))
    .with({ kind: "setSchedule" }, (set) => ({
      goals: data.goals,
      blocks: data.blocks,
      parents: data.parents,
      tracks: data.tracks,
      schedule: setSchedulePlacement(data.schedule, set.placement),
      dues: data.dues,
    }))
    .with({ kind: "unsetSchedule" }, (unset) => ({
      goals: data.goals,
      blocks: data.blocks,
      parents: data.parents,
      tracks: data.tracks,
      schedule: unsetSchedulePlacement(data.schedule, unset.goal),
      dues: data.dues,
    }))
    .with({ kind: "setDue" }, (set) => ({
      goals: data.goals,
      blocks: data.blocks,
      parents: data.parents,
      tracks: data.tracks,
      schedule: data.schedule,
      dues: setDueRow(data.dues, set.goal, set.due),
    }))
    .with({ kind: "unsetDue" }, (unset) => ({
      goals: data.goals,
      blocks: data.blocks,
      parents: data.parents,
      tracks: data.tracks,
      schedule: data.schedule,
      dues: unsetDueRow(data.dues, unset.goal),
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
