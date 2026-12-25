import type { IconName } from "../icons.ts";

export type GoalState = "todo" | "active" | "done" | "unfinished" | "dropped";

export function stateIcon(state: GoalState): IconName {
  if (state === "todo") return "state-todo";
  if (state === "active") return "state-active";
  if (state === "done") return "state-done";
  if (state === "unfinished") return "state-unfinished";
  return "state-dropped";
}

export function nextState(state: GoalState): GoalState {
  if (state === "todo") return "active";
  if (state === "active") return "done";
  if (state === "done") return "todo";
  if (state === "unfinished") return "done";
  return "todo";
}
