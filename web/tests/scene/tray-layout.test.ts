import assert from "node:assert/strict";
import { test } from "node:test";
import type { GoalRecord } from "../../src/domain/goals.ts";
import {
  layoutTrayGraph,
  matchingGoalIds,
  trayComponentId,
} from "../../src/scene/tray-layout.ts";

function goal(id: string, title: string): GoalRecord {
  return { id, title, description: "", state: "needsAction" };
}

test("unrelated unscheduled goals are separate components", () => {
  const goals = new Map([
    ["g/a", goal("g/a", "Alpha")],
    ["g/b", goal("g/b", "Bravo")],
  ]);
  const layout = layoutTrayGraph({
    goals,
    parents: [],
    blocks: [],
    schedule: [],
  });
  assert.equal(layout.components.length, 2);
  assert.equal(layout.components[0]?.goals.length, 1);
  assert.equal(layout.components[1]?.goals.length, 1);
});

test("parent links keep a tree in one component with ancestry levels", () => {
  const goals = new Map([
    ["g/parent", goal("g/parent", "Parent")],
    ["g/child", goal("g/child", "Child")],
  ]);
  const layout = layoutTrayGraph({
    goals,
    parents: [{ child: "g/child", parent: "g/parent" }],
    blocks: [],
    schedule: [],
  });
  assert.equal(layout.components.length, 1);
  const component = layout.components[0];
  if (component === undefined) return;
  assert.equal(component.levelCount, 2);
  const parent = component.nodes.find((node) => node.goal === "g/parent");
  const child = component.nodes.find((node) => node.goal === "g/child");
  assert.equal(parent?.level, 0);
  assert.equal(child?.level, 1);
});

test("blocks edges join otherwise unrelated unscheduled goals", () => {
  const goals = new Map([
    ["g/blocker", goal("g/blocker", "Blocker")],
    ["g/blocked", goal("g/blocked", "Blocked")],
  ]);
  const layout = layoutTrayGraph({
    goals,
    parents: [],
    blocks: [{ blocker: "g/blocker", blocked: "g/blocked" }],
    schedule: [],
  });
  assert.equal(layout.components.length, 1);
  assert.deepEqual(layout.components[0]?.goals, ["g/blocked", "g/blocker"]);
});

test("scheduled goals leave the tray graph", () => {
  const goals = new Map([
    ["g/open", goal("g/open", "Open")],
    ["g/placed", goal("g/placed", "Placed")],
  ]);
  const layout = layoutTrayGraph({
    goals,
    parents: [],
    blocks: [],
    schedule: [{ goal: "g/placed", cycle: "c/1" }],
  });
  assert.equal(layout.components.length, 1);
  assert.deepEqual(layout.components[0]?.goals, ["g/open"]);
});

test("matchingGoalIds skips scheduled goals and empty queries", () => {
  const goals = new Map([
    ["g/open", { ...goal("g/open", "Open notes"), description: "tray" }],
    ["g/placed", goal("g/placed", "Placed notes")],
  ]);
  assert.deepEqual(
    matchingGoalIds({
      goals,
      schedule: [{ goal: "g/placed", cycle: "c/1" }],
      query: "notes",
    }),
    ["g/open"],
  );
  assert.deepEqual(
    matchingGoalIds({
      goals,
      schedule: [],
      query: "   ",
    }),
    [],
  );
});

test("trayComponentId is the lexicographically first member", () => {
  assert.equal(trayComponentId(["g/z", "g/a", "g/m"]), "g/a");
  assert.equal(trayComponentId([]), "");
});
