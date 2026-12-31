import { match } from "ts-pattern";
import type { IconName } from "../../design/src/icons.ts";
import type { GoalState } from "./domain/types.ts";
import { Goal } from "./protocol/schema.generated.ts";

export const GOAL_STATES: readonly GoalState[] = Goal.shape.state.options;

export function stateIcon(state: GoalState): IconName {
  return match(state)
    .returnType<IconName>()
    .with("needsAction", () => "state-todo")
    .with("inProgress", () => "state-active")
    .with("completed", () => "state-done")
    .with("cancelled", () => "state-dropped")
    .exhaustive();
}

export function stateLabel(state: GoalState): string {
  return match(state)
    .with("needsAction", () => "To do")
    .with("inProgress", () => "In progress")
    .with("completed", () => "Done")
    .with("cancelled", () => "Dropped")
    .exhaustive();
}
