import assert from "node:assert/strict";
import { test } from "node:test";
import {
  blockedByGoals,
  blockedGoals,
  type DependencyEdge,
  downstreamBlockedIds,
  edgesWithoutGoal,
  goalIsBlocked,
} from "../../src/domain/dependencies.ts";
import type { GoalState, GoalStateMap } from "../../src/domain/goals.ts";

test("a needs-action or in-progress requirement blocks the dependent goal", () => {
  const edges = [edge("goal-b", "goal-a"), edge("goal-c", "goal-a")];
  assert.equal(
    goalIsBlocked(
      "goal-a",
      edges,
      stateMap([
        ["goal-a", "needsAction"],
        ["goal-b", "needsAction"],
        ["goal-c", "cancelled"],
      ]),
    ),
    true,
  );
  assert.equal(
    goalIsBlocked(
      "goal-a",
      [edge("goal-b", "goal-a")],
      stateMap([
        ["goal-a", "needsAction"],
        ["goal-b", "inProgress"],
      ]),
    ),
    true,
  );
});

test("a completed requirement leaves the goal unblocked", () => {
  const edges = [edge("goal-b", "goal-a")];
  assert.equal(
    goalIsBlocked(
      "goal-a",
      edges,
      stateMap([
        ["goal-a", "needsAction"],
        ["goal-b", "completed"],
      ]),
    ),
    false,
  );
  assert.deepEqual(edges, [edge("goal-b", "goal-a")]);
});

test("a cancelled requirement leaves the goal unblocked", () => {
  const edges = [edge("goal-b", "goal-a"), edge("goal-c", "goal-a")];
  assert.equal(
    goalIsBlocked(
      "goal-a",
      edges,
      stateMap([
        ["goal-a", "inProgress"],
        ["goal-b", "cancelled"],
        ["goal-c", "completed"],
      ]),
    ),
    false,
  );
});

test("a requirement missing from the goal map blocks the dependent goal", () => {
  assert.equal(
    goalIsBlocked(
      "goal-a",
      [edge("goal-b", "goal-a")],
      stateMap([["goal-a", "needsAction"]]),
    ),
    true,
  );
});

test("the dependent goal is the blocked end of the edge", () => {
  const edges = [edge("goal-b", "goal-a")];
  const open = stateMap([
    ["goal-a", "needsAction"],
    ["goal-b", "needsAction"],
  ]);
  assert.equal(goalIsBlocked("goal-a", edges, open), true);
  assert.equal(goalIsBlocked("goal-b", edges, open), false);
});

test("a goal with no requirements is unblocked", () => {
  assert.equal(
    goalIsBlocked("goal-a", [], stateMap([["goal-a", "needsAction"]])),
    false,
  );
  assert.equal(
    goalIsBlocked(
      "goal-z",
      [edge("goal-b", "goal-a")],
      stateMap([
        ["goal-a", "needsAction"],
        ["goal-b", "needsAction"],
      ]),
    ),
    false,
  );
});

test("a finished goal with an unfinished requirement is blocked", () => {
  assert.equal(
    goalIsBlocked(
      "goal-a",
      [edge("goal-b", "goal-a")],
      stateMap([
        ["goal-a", "completed"],
        ["goal-b", "needsAction"],
      ]),
    ),
    true,
  );
  assert.equal(
    goalIsBlocked(
      "goal-a",
      [edge("goal-b", "goal-a")],
      stateMap([
        ["goal-a", "cancelled"],
        ["goal-b", "inProgress"],
      ]),
    ),
    true,
  );
});

test("blocked-by and blocked lists follow edge direction", () => {
  const blocks = [edge("goal-b", "goal-a"), edge("goal-a", "goal-c")];
  assert.deepEqual(blockedByGoals("goal-a", blocks), ["goal-b"]);
  assert.deepEqual(blockedGoals("goal-a", blocks), ["goal-c"]);
});

test("downstream blocked ids follow the chain of explicit edges", () => {
  const blocks = [
    edge("notes", "alpha"),
    edge("alpha", "launch"),
    edge("invite", "notes"),
  ];
  assert.deepEqual([...downstreamBlockedIds("notes", blocks)].sort(), [
    "alpha",
    "launch",
  ]);
  assert.deepEqual([...downstreamBlockedIds("launch", blocks)], []);
});

test("removing a goal drops edges that touch it", () => {
  const blocks = [edge("goal-b", "goal-a"), edge("goal-a", "goal-c")];
  assert.equal(edgesWithoutGoal(blocks, "goal-z"), blocks);
  assert.deepEqual(edgesWithoutGoal(blocks, "goal-a"), []);
});

function edge(blocker: string, blocked: string): DependencyEdge {
  return { blocker, blocked };
}

function stateMap(
  entries: readonly (readonly [string, GoalState])[],
): GoalStateMap {
  return new Map(entries);
}
