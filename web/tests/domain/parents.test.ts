import assert from "node:assert/strict";
import { test } from "node:test";
import {
  descendantIds,
  downstreamBlocks,
  parentChain,
  parentOf,
  parentsWithoutEdge,
  parentsWithoutGoal,
  setParentLink,
  unsetParentLink,
} from "../../src/domain/parents.ts";

test("setParentLink overwrites the parent for one child and keeps others", () => {
  const first = setParentLink([], { child: "goal-a", parent: "goal-b" });
  assert.deepEqual(first, [{ child: "goal-a", parent: "goal-b" }]);
  const replaced = setParentLink(first, {
    child: "goal-a",
    parent: "goal-c",
  });
  assert.deepEqual(replaced, [{ child: "goal-a", parent: "goal-c" }]);
  const withSecond = setParentLink(replaced, {
    child: "goal-d",
    parent: "goal-b",
  });
  assert.deepEqual(withSecond, [
    { child: "goal-a", parent: "goal-c" },
    { child: "goal-d", parent: "goal-b" },
  ]);
});

test("unsetParentLink drops only that child", () => {
  const links = [
    { child: "goal-a", parent: "goal-b" },
    { child: "goal-c", parent: "goal-b" },
  ];
  assert.deepEqual(unsetParentLink(links, "goal-a"), [
    { child: "goal-c", parent: "goal-b" },
  ]);
  assert.equal(unsetParentLink(links, "goal-z"), links);
});

test("parentsWithoutGoal drops links that name the goal as child or parent", () => {
  const links = [
    { child: "goal-a", parent: "goal-b" },
    { child: "goal-c", parent: "goal-a" },
    { child: "goal-d", parent: "goal-e" },
  ];
  assert.deepEqual(parentsWithoutGoal(links, "goal-a"), [
    { child: "goal-d", parent: "goal-e" },
  ]);
  assert.equal(parentsWithoutGoal(links, "goal-z"), links);
});

test("parent chain walks containment from the root down", () => {
  const links = [
    { child: "notes", parent: "launch" },
    { child: "launch", parent: "alpha" },
  ];
  assert.equal(parentOf("notes", links), "launch");
  assert.deepEqual(parentChain("notes", links), ["alpha", "launch"]);
});

test("descendants include nested children and skip the goal itself", () => {
  const found = descendantIds("alpha", [
    { child: "launch", parent: "alpha" },
    { child: "notes", parent: "launch" },
    { child: "invite", parent: "other" },
  ]);
  assert.deepEqual([...found].sort(), ["launch", "notes"]);
});

test("a parent shows as a via-parent block and is not listed twice", () => {
  const rows = downstreamBlocks(
    "notes",
    [
      { blocker: "notes", blocked: "launch" },
      { blocker: "notes", blocked: "invite" },
    ],
    [{ child: "notes", parent: "launch" }],
  );
  assert.deepEqual(rows, [
    { goal: "launch", viaParent: true },
    { goal: "invite", viaParent: false },
  ]);
});

test("parentsWithoutEdge drops a parent that used that dependency edge", () => {
  const links = [
    { child: "goal-a", parent: "goal-b" },
    { child: "goal-c", parent: "goal-d" },
  ];
  assert.deepEqual(
    parentsWithoutEdge(links, { blocker: "goal-a", blocked: "goal-b" }),
    [{ child: "goal-c", parent: "goal-d" }],
  );
  assert.equal(
    parentsWithoutEdge(links, { blocker: "goal-a", blocked: "goal-z" }),
    links,
  );
});
