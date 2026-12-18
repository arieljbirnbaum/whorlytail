import assert from "node:assert/strict";
import { test } from "node:test";
import type { GoalRecord } from "../../src/domain/goals.ts";
import {
  clampTrayScrollY,
  layoutTrayGraph,
  matchingGoalIds,
  stackComponents,
  stackHeight,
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
  assert.deepEqual(
    layout.components.map((row) => row.goals),
    [["g/a"], ["g/b"]],
  );
});

test("comprises ancestry lays out left to right", () => {
  const goals = new Map([
    ["g/child", goal("g/child", "Child")],
    ["g/parent", goal("g/parent", "Parent")],
  ]);
  const layout = layoutTrayGraph({
    goals,
    parents: [{ child: "g/child", parent: "g/parent" }],
    blocks: [],
    schedule: [],
  });
  assert.equal(layout.components.length, 1);
  const component = layout.components[0];
  if (component === undefined) throw new Error("missing component");
  assert.equal(component.levelCount, 2);
  const parent = component.nodes.find((node) => node.goal === "g/parent");
  const child = component.nodes.find((node) => node.goal === "g/child");
  assert.equal(parent?.level, 0);
  assert.equal(child?.level, 1);
});

test("dependency edges join connected components", () => {
  const goals = new Map([
    ["g/a", goal("g/a", "Alpha")],
    ["g/b", goal("g/b", "Bravo")],
  ]);
  const layout = layoutTrayGraph({
    goals,
    parents: [],
    blocks: [{ blocker: "g/a", blocked: "g/b" }],
    schedule: [],
  });
  assert.equal(layout.components.length, 1);
  assert.deepEqual(layout.components[0]?.goals, ["g/a", "g/b"]);
});

test("scheduled goals leave the tray", () => {
  const goals = new Map([
    ["g/a", goal("g/a", "Alpha")],
    ["g/b", goal("g/b", "Bravo")],
  ]);
  const layout = layoutTrayGraph({
    goals,
    parents: [],
    blocks: [],
    schedule: [{ goal: "g/a", cycle: "c/1" }],
  });
  assert.equal(layout.components.length, 1);
  assert.deepEqual(layout.components[0]?.goals, ["g/b"]);
});

test("bottom dock stacks from the calendar-facing top rim", () => {
  const goals = new Map([["g/a", goal("g/a", "Alpha")]]);
  const layout = layoutTrayGraph({
    goals,
    parents: [],
    blocks: [],
    schedule: [],
  });
  const rects = stackComponents({
    components: layout.components,
    dock: "bottom",
    trayTop: 400,
    trayHeight: 160,
    scrollY: 0,
    scrollXByComponent: new Map(),
    trayWidth: 800,
  });
  assert.equal(rects.length, 1);
  assert.equal(rects[0]?.y, 412);
});

test("top dock hugs the calendar-facing bottom rim", () => {
  const goals = new Map([["g/a", goal("g/a", "Alpha")]]);
  const layout = layoutTrayGraph({
    goals,
    parents: [],
    blocks: [],
    schedule: [],
  });
  const height = stackHeight({
    components: layout.components,
    trayWidth: 800,
  });
  const trayTop = 0;
  const trayHeight = 160;
  const rects = stackComponents({
    components: layout.components,
    dock: "top",
    trayTop,
    trayHeight,
    scrollY: 0,
    scrollXByComponent: new Map(),
    trayWidth: 800,
  });
  assert.equal(rects.length, 1);
  assert.equal(rects[0]?.y, trayTop + trayHeight - 12 - height);
});

test("singleton tray goals share a row when the tray is wide", () => {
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
  const rects = stackComponents({
    components: layout.components,
    dock: "bottom",
    trayTop: 0,
    trayHeight: 200,
    scrollY: 0,
    scrollXByComponent: new Map(),
    trayWidth: 800,
  });
  assert.equal(rects.length, 2);
  assert.equal(rects[0]?.y, rects[1]?.y);
  assert.notEqual(rects[0]?.x, rects[1]?.x);
  const narrow = stackComponents({
    components: layout.components,
    dock: "bottom",
    trayTop: 0,
    trayHeight: 200,
    scrollY: 0,
    scrollXByComponent: new Map(),
    trayWidth: 180,
  });
  assert.notEqual(narrow[0]?.y, narrow[1]?.y);
});

test("search matches unscheduled titles", () => {
  const goals = new Map([
    ["g/a", goal("g/a", "Alpha")],
    ["g/b", goal("g/b", "Bravo")],
  ]);
  assert.deepEqual(matchingGoalIds({ goals, schedule: [], query: "alp" }), [
    "g/a",
  ]);
  assert.deepEqual(
    matchingGoalIds({
      goals,
      schedule: [{ goal: "g/a", cycle: "c/1" }],
      query: "alp",
    }),
    [],
  );
});

test("tray scroll clamps to content", () => {
  assert.equal(
    clampTrayScrollY({ scrollY: -10, contentHeight: 400, trayHeight: 160 }),
    0,
  );
  assert.equal(
    clampTrayScrollY({ scrollY: 900, contentHeight: 400, trayHeight: 160 }),
    240,
  );
});
