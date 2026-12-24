import type { GoalState as GlyphState } from "../design/ui/state.ts";
import { resolveInstantMs } from "../domain/datetime.ts";
import type { GoalRecord, GoalState } from "../domain/goals.ts";
import { isFinished } from "../domain/goals.ts";
import type { DueRow } from "../domain/schedule.ts";

export function goalGlyphState(input: {
  readonly record: GoalRecord;
  readonly dues: readonly DueRow[];
  readonly nowMs: number;
}): GlyphState {
  if (input.record.state === "completed") return "done";
  if (input.record.state === "cancelled") return "dropped";
  for (const row of input.dues) {
    if (row.goal !== input.record.id) continue;
    const dueMs = resolveInstantMs(row.due);
    if (
      dueMs !== null &&
      dueMs < input.nowMs &&
      !isFinished(input.record.state)
    ) {
      return "unfinished";
    }
  }
  if (input.record.state === "inProgress") return "active";
  return "todo";
}

export function nextGlyphDomainState(state: GoalState): GoalState {
  if (state === "needsAction") return "inProgress";
  if (state === "inProgress") return "completed";
  if (state === "completed") return "needsAction";
  return "needsAction";
}
