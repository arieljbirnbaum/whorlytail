import type { IconName } from "../../src/design/icons";
import type { PlanAccentId } from "../../src/design/tokens";

export type ScenarioId =
  | "s01"
  | "s02"
  | "s03"
  | "s04"
  | "s05"
  | "s06"
  | "s07"
  | "s08"
  | "s09"
  | "s10";

export type Surface = "calendar" | "focus" | "review";
export type PlanVisibility = "show" | "dim" | "hide";
export type GoalState = "todo" | "active" | "done" | "unfinished" | "dropped";

export type TrackFixture = {
  id: string;
  planId: string;
  label: string;
  scale: string;
  cycles: ReadonlyArray<CycleFixture>;
};

export type CycleFixture = {
  id: string;
  title: string;
  when: string;
  goals: ReadonlyArray<string>;
  remaining: string;
  unfinished: boolean;
};

export type PlanFixture = {
  id: string;
  title: string;
  accent: PlanAccentId;
  visibility: PlanVisibility;
  tracks: number;
};

export type GoalFixture = {
  id: string;
  title: string;
  state: GoalState;
  queued: boolean;
  parentId: string;
  sequence: string;
};

export type LogEntry = {
  id: string;
  stamp: string;
  body: string;
};

export type ToastState = {
  message: string;
  undoLabel: string;
};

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

export function accentVar(accent: PlanAccentId): string {
  return `var(--wt-plan-${accent}-solid)`;
}

export function accentBg(accent: PlanAccentId): string {
  return `var(--wt-plan-${accent}-bg)`;
}
