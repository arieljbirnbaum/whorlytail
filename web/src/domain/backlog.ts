import { match } from "ts-pattern";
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

export interface BacklogData {
  readonly goals: ReadonlyMap<string, GoalRecord>;
  readonly blocks: readonly DependencyEdge[];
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
    };

export function applyBacklogMutation(
  data: BacklogData,
  mutation: BacklogMutation,
): BacklogData {
  return match(mutation)
    .with({ kind: "setGoal" }, (setGoal) => ({
      goals: applySetGoal(data.goals, setGoal),
      blocks: data.blocks,
    }))
    .with({ kind: "setState" }, (setState) => ({
      goals: applySetState(data.goals, setState),
      blocks: data.blocks,
    }))
    .with({ kind: "removeGoal" }, (remove) => ({
      goals: applyRemoveGoal(data.goals, remove.goal),
      blocks: edgesWithoutGoal(data.blocks, remove.goal),
    }))
    .with({ kind: "addDependencyEdge" }, (add) => ({
      goals: data.goals,
      blocks: addDependencyEdge(data.blocks, add.edge),
    }))
    .with({ kind: "removeDependencyEdge" }, (remove) => ({
      goals: data.goals,
      blocks: removeDependencyEdge(data.blocks, remove.edge),
    }))
    .exhaustive();
}
