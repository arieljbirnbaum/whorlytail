import assert from "node:assert/strict";
import { test } from "node:test";
import type { GoalRecord } from "../../src/domain/goals.ts";
import {
  clampComponentScrollX,
  clampTrayScrollY,
  componentScrollCues,
  layoutTrayGraph,
  matchingGoalIds,
  stackComponents,
  stackHeight,
  trayComponentIndexAt,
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

test("each goal tree keeps its own horizontal scroll and edge cues", () => {
  const goals = new Map([
    ["g/parent", goal("g/parent", "Parent tree")],
    ["g/child", goal("g/child", "Child tree")],
    ["g/other", goal("g/other", "Other root")],
    ["g/leaf", goal("g/leaf", "Other child")],
  ]);
  const layout = layoutTrayGraph({
    goals,
    parents: [
      { child: "g/child", parent: "g/parent" },
      { child: "g/leaf", parent: "g/other" },
    ],
    blocks: [],
    schedule: [],
  });
  assert.equal(layout.components.length, 2);
  const first = layout.components[0];
  const second = layout.components[1];
  if (first === undefined || second === undefined) {
    assert.fail("expected two goal trees");
  }
  const trayWidth = 390;
  const firstMax = clampComponentScrollX({
    scrollX: 10_000,
    component: first,
    trayWidth,
  });
  const secondHeld = clampComponentScrollX({
    scrollX: 0,
    component: second,
    trayWidth,
  });
  assert.ok(firstMax > 0);
  assert.equal(secondHeld, 0);
  const scrolled = componentScrollCues({
    scrollX: firstMax,
    component: first,
    trayWidth,
  });
  assert.equal(scrolled.canScrollLeft, true);
  assert.equal(scrolled.canScrollRight, false);
  const parked = componentScrollCues({
    scrollX: 0,
    component: first,
    trayWidth,
  });
  assert.equal(parked.canScrollLeft, false);
  assert.equal(parked.canScrollRight, true);
});

test("a point in a later goal tree hits that tree, and empty tray space hits none", () => {
  const goals = new Map([
    ["g/parent", goal("g/parent", "Alpha parent")],
    ["g/child", goal("g/child", "Alpha child")],
    ["g/other", goal("g/other", "Bravo parent")],
    ["g/leaf", goal("g/leaf", "Bravo child")],
  ]);
  const layout = layoutTrayGraph({
    goals,
    parents: [
      { child: "g/child", parent: "g/parent" },
      { child: "g/leaf", parent: "g/other" },
    ],
    blocks: [],
    schedule: [],
  });
  assert.equal(layout.components.length, 2);
  const trayTop = 500;
  const trayHeight = 160;
  const trayWidth = 390;
  const firstBandY = trayTop + 12 + 8;
  const secondBandY = trayTop + 12 + 34 + 18 + 8;
  assert.equal(
    trayComponentIndexAt({
      components: layout.components,
      dock: "bottom",
      trayTop,
      trayHeight,
      scrollY: 0,
      scrollXByComponent: new Map(),
      trayWidth,
      x: 40,
      y: firstBandY,
    }),
    0,
  );
  assert.equal(
    trayComponentIndexAt({
      components: layout.components,
      dock: "bottom",
      trayTop,
      trayHeight,
      scrollY: 0,
      scrollXByComponent: new Map(),
      trayWidth,
      x: 200,
      y: secondBandY,
    }),
    1,
  );
  assert.equal(
    trayComponentIndexAt({
      components: layout.components,
      dock: "bottom",
      trayTop,
      trayHeight,
      scrollY: 0,
      scrollXByComponent: new Map(),
      trayWidth,
      x: 200,
      y: trayTop + 4,
    }),
    null,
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
