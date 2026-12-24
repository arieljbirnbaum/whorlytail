import { match } from "ts-pattern";
import type { BacklogMutation } from "./backlog.ts";

export function queuedGoalIdsFromMutations(
  mutations: readonly BacklogMutation[],
): ReadonlySet<string> {
  const ids = new Set<string>();
  for (const mutation of mutations) {
    collectQueuedGoalIds(mutation, ids);
  }
  return ids;
}

function collectQueuedGoalIds(
  mutation: BacklogMutation,
  ids: Set<string>,
): void {
  match(mutation)
    .with({ kind: "setGoal" }, (row) => {
      ids.add(row.goal);
    })
    .with({ kind: "setState" }, (row) => {
      ids.add(row.goal);
    })
    .with({ kind: "removeGoal" }, (row) => {
      ids.add(row.goal);
    })
    .with({ kind: "addDependencyEdge" }, (row) => {
      ids.add(row.edge.blocker);
      ids.add(row.edge.blocked);
    })
    .with({ kind: "removeDependencyEdge" }, (row) => {
      ids.add(row.edge.blocker);
      ids.add(row.edge.blocked);
    })
    .with({ kind: "setParent" }, (row) => {
      ids.add(row.link.child);
      ids.add(row.link.parent);
    })
    .with({ kind: "unsetParent" }, (row) => {
      ids.add(row.goal);
    })
    .with({ kind: "setSchedule" }, (row) => {
      ids.add(row.placement.goal);
    })
    .with({ kind: "unsetSchedule" }, (row) => {
      ids.add(row.goal);
    })
    .with({ kind: "setDue" }, (row) => {
      ids.add(row.goal);
    })
    .with({ kind: "unsetDue" }, (row) => {
      ids.add(row.goal);
    })
    .with({ kind: "setGoalOutcome" }, (row) => {
      ids.add(row.goal);
    })
    .with({ kind: "bulk" }, (row) => {
      for (const nested of row.commands) collectQueuedGoalIds(nested, ids);
    })
    .with({ kind: "addTrack" }, () => {})
    .with({ kind: "removeTrack" }, () => {})
    .with({ kind: "moveTrack" }, () => {})
    .with({ kind: "addCycle" }, () => {})
    .with({ kind: "removeCycle" }, () => {})
    .with({ kind: "setCycleInterval" }, () => {})
    .with({ kind: "moveCycle" }, () => {})
    .with({ kind: "setCycleOutcome" }, () => {})
    .with({ kind: "appendCycleRemark" }, () => {})
    .with({ kind: "removeCycleRemark" }, () => {})
    .with({ kind: "finishCycle" }, () => {})
    .with({ kind: "unfinishCycle" }, () => {})
    .exhaustive();
}
