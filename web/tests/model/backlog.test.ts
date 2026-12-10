import assert from "node:assert/strict";
import { test } from "node:test";
import type { DependencyEdge } from "../../src/domain/dependencies.ts";
import type { GoalRecord } from "../../src/domain/goals.ts";
import type { ParentLink } from "../../src/domain/parents.ts";
import {
  mergeEdges,
  mergeGoalRecords,
  mergeParents,
} from "../../src/model/backlog.ts";

const goalA: GoalRecord = {
  id: "goal-a",
  state: "needsAction",
  title: "Alpha",
  description: "",
};
const goalB: GoalRecord = {
  id: "goal-b",
  state: "inProgress",
  title: "Beta",
  description: "note",
};

test("merge keeps the same goal object when the fields match", () => {
  const previous = new Map<string, GoalRecord>([
    [goalA.id, goalA],
    [goalB.id, goalB],
  ]);
  const incoming = new Map<string, GoalRecord>([
    [
      goalA.id,
      {
        id: goalA.id,
        state: goalA.state,
        title: goalA.title,
        description: goalA.description,
      },
    ],
    [
      goalB.id,
      {
        id: goalB.id,
        state: "completed",
        title: goalB.title,
        description: goalB.description,
      },
    ],
  ]);
  const merged = mergeGoalRecords(previous, incoming);
  assert.equal(merged.get(goalA.id), goalA);
  assert.notEqual(merged.get(goalB.id), goalB);
  assert.equal(merged.get(goalB.id)?.state, "completed");
  assert.equal(merged.has("gone"), false);
});

test("merge keeps an unchanged edge object and drops edges the snapshot left out", () => {
  const kept = edge("goal-b", "goal-a");
  const incomingNew = edge("goal-a", "goal-d");
  const merged = mergeEdges(
    [edge("goal-c", "goal-a"), kept],
    [incomingNew, edge("goal-b", "goal-a")],
  );
  assert.equal(findEdge(merged, "goal-b", "goal-a"), kept);
  assert.equal(findEdge(merged, "goal-a", "goal-d"), incomingNew);
  assert.equal(findEdge(merged, "goal-c", "goal-a"), undefined);
  assert.deepEqual(
    merged.map((item: DependencyEdge) => item.blocker),
    ["goal-a", "goal-b"],
  );
});

test("merge keeps an unchanged parent link and drops links the snapshot left out", () => {
  const kept = link("goal-a", "goal-b");
  const incomingNew = link("goal-c", "goal-d");
  const merged = mergeParents(
    [link("goal-e", "goal-f"), kept],
    [incomingNew, link("goal-a", "goal-b")],
  );
  assert.equal(findLink(merged, "goal-a", "goal-b"), kept);
  assert.equal(findLink(merged, "goal-c", "goal-d"), incomingNew);
  assert.equal(findLink(merged, "goal-e", "goal-f"), undefined);
  assert.deepEqual(
    merged.map((item: ParentLink) => item.child),
    ["goal-a", "goal-c"],
  );
});

function edge(blocker: string, blocked: string): DependencyEdge {
  return { blocker, blocked };
}

function link(child: string, parent: string): ParentLink {
  return { child, parent };
}

function findEdge(
  edges: readonly DependencyEdge[],
  blocker: string,
  blocked: string,
): DependencyEdge | undefined {
  return edges.find(
    (item) => item.blocker === blocker && item.blocked === blocked,
  );
}

function findLink(
  links: readonly ParentLink[],
  child: string,
  parent: string,
): ParentLink | undefined {
  return links.find((item) => item.child === child && item.parent === parent);
}
