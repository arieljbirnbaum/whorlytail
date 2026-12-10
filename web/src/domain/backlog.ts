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
import {
  type ParentLink,
  parentsWithoutEdge,
  parentsWithoutGoal,
  setParentLink,
  unsetParentLink,
} from "./parents.ts";

export interface BacklogData {
  readonly goals: ReadonlyMap<string, GoalRecord>;
  readonly blocks: readonly DependencyEdge[];
  readonly parents: readonly ParentLink[];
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
  | { readonly kind: "unsetParent"; readonly goal: string };

export function applyBacklogMutation(
  data: BacklogData,
  mutation: BacklogMutation,
): BacklogData {
  return match(mutation)
    .with({ kind: "setGoal" }, (setGoal) => ({
      goals: applySetGoal(data.goals, setGoal),
      blocks: data.blocks,
      parents: data.parents,
    }))
    .with({ kind: "setState" }, (setState) => ({
      goals: applySetState(data.goals, setState),
      blocks: data.blocks,
      parents: data.parents,
    }))
    .with({ kind: "removeGoal" }, (remove) => ({
      goals: applyRemoveGoal(data.goals, remove.goal),
      blocks: edgesWithoutGoal(data.blocks, remove.goal),
      parents: parentsWithoutGoal(data.parents, remove.goal),
    }))
    .with({ kind: "addDependencyEdge" }, (add) => ({
      goals: data.goals,
      blocks: addDependencyEdge(data.blocks, add.edge),
      parents: data.parents,
    }))
    .with({ kind: "removeDependencyEdge" }, (remove) => ({
      goals: data.goals,
      blocks: removeDependencyEdge(data.blocks, remove.edge),
      parents: parentsWithoutEdge(data.parents, remove.edge),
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
      };
    })
    .with({ kind: "unsetParent" }, (unset) => ({
      goals: data.goals,
      blocks: data.blocks,
      parents: unsetParentLink(data.parents, unset.goal),
    }))
    .exhaustive();
}
