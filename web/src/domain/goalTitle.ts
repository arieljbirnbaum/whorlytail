import type { Goal } from "./types.ts";

export function goalTitle(goal: Goal): string {
  return goal.title.length === 0 ? "Untitled" : goal.title;
}
