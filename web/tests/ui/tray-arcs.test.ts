import assert from "node:assert/strict";
import { test } from "node:test";
import { trayArcs } from "../../src/design/tray-arcs.ts";

test("tray arcs stay in the right gutter", () => {
  const cards = new Map([
    ["blocker", { right: 240, midY: 40 }],
    ["blocked", { right: 240, midY: 120 }],
  ]);
  const arcs = trayArcs({
    edges: [{ blocker: "blocker", blocked: "blocked" }],
    cards,
    gutterX: 272,
    maxX: 288,
  });
  assert.equal(arcs.length, 1);
  const arc = arcs[0];
  assert.notEqual(arc, undefined);
  if (arc === undefined) return;
  assert.equal(arc.d.includes("C 272 "), true);
  assert.equal(arc.d.includes("M 240 40"), true);
  assert.equal(arc.d.includes("240 120"), true);
});

test("tray arcs skip edges whose goals are not on the tray", () => {
  const arcs = trayArcs({
    edges: [{ blocker: "missing", blocked: "also-missing" }],
    cards: new Map(),
    gutterX: 272,
    maxX: 288,
  });
  assert.deepEqual(arcs, []);
});
