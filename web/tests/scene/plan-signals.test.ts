import assert from "node:assert/strict";
import { test } from "node:test";
import {
  PLAN_ACCENT_IDS,
  planAccentSlot,
} from "../../src/design/plan-accent.ts";
import type { GoalRecord } from "../../src/domain/goals.ts";
import type { WireTrackRow } from "../../src/domain/tracks.ts";
import {
  NOW_TICK_HALF,
  planDueAnchors,
  planTensionEdges,
  planUnfinishedBusiness,
  UB_BADGE_HALF,
  UB_NOW_LANE_GAP,
  ubTrackerPinX,
} from "../../src/scene/plan-signals.ts";

function goal(
  id: string,
  title: string,
  state: GoalRecord["state"],
): GoalRecord {
  return { id, title, description: "", state };
}

function wall(local: string): {
  readonly wall: { readonly local: string; readonly timeZone: string };
} {
  return { wall: { local, timeZone: "Europe/Berlin" } };
}

const tracks: readonly WireTrackRow[] = [
  {
    track: "t/week",
    cycles: [
      {
        cycle: "c/early",
        interval: {
          startTime: wall("2026-12-08T00:00:00"),
          endTime: wall("2026-12-15T00:00:00"),
        },
      },
      {
        cycle: "c/late",
        interval: {
          startTime: wall("2026-12-22T00:00:00"),
          endTime: wall("2026-12-29T00:00:00"),
        },
      },
    ],
  },
];

test("due anchors stay quiet until overdue or scheduled past due", () => {
  const goals = new Map([
    ["g/quiet", goal("g/quiet", "Quiet", "needsAction")],
    ["g/late", goal("g/late", "Late", "needsAction")],
  ]);
  const nowMs = Date.parse("2026-12-10T12:00:00+01:00");
  const quiet = planDueAnchors({
    dues: [{ goal: "g/quiet", due: wall("2026-12-12T17:00:00") }],
    schedule: [{ goal: "g/quiet", cycle: "c/early" }],
    tracks,
    goals,
    nowMs,
  });
  assert.equal(quiet.length, 1);
  assert.equal(quiet[0]?.strain, false);

  const pastDue = planDueAnchors({
    dues: [{ goal: "g/late", due: wall("2026-12-10T09:00:00") }],
    schedule: [{ goal: "g/late", cycle: "c/late" }],
    tracks,
    goals,
    nowMs,
  });
  assert.equal(pastDue[0]?.strain, true);
});

test("tension edges flag a blocked goal scheduled before its blocker", () => {
  const goals = new Map([
    ["g/blocker", goal("g/blocker", "Blocker", "needsAction")],
    ["g/blocked", goal("g/blocked", "Blocked", "needsAction")],
  ]);
  const found = planTensionEdges({
    blocks: [{ blocker: "g/blocker", blocked: "g/blocked" }],
    schedule: [
      { goal: "g/blocker", cycle: "c/late" },
      { goal: "g/blocked", cycle: "c/early" },
    ],
    tracks,
    goals,
  });
  assert.equal(found.length, 1);
  assert.deepEqual(found[0]?.edge, {
    blocker: "g/blocker",
    blocked: "g/blocked",
  });

  const ordered = planTensionEdges({
    blocks: [{ blocker: "g/blocker", blocked: "g/blocked" }],
    schedule: [
      { goal: "g/blocker", cycle: "c/early" },
      { goal: "g/blocked", cycle: "c/late" },
    ],
    tracks,
    goals,
  });
  assert.equal(ordered.length, 0);

  const finished = planTensionEdges({
    blocks: [{ blocker: "g/blocker", blocked: "g/blocked" }],
    schedule: [
      { goal: "g/blocker", cycle: "c/late" },
      { goal: "g/blocked", cycle: "c/early" },
    ],
    tracks,
    goals: new Map([
      ["g/blocker", goal("g/blocker", "Blocker", "completed")],
      ["g/blocked", goal("g/blocked", "Blocked", "needsAction")],
    ]),
  });
  assert.equal(finished.length, 0);
});

test("unfinished business includes reviewable cycles and overdue goals", () => {
  const goals = new Map([
    ["g/overdue", goal("g/overdue", "Overdue", "needsAction")],
    ["g/done", goal("g/done", "Done", "completed")],
  ]);
  const nowMs = Date.parse("2026-12-20T12:00:00+01:00");
  const targets = planUnfinishedBusiness({
    reviewableCycles: new Set(["c/early"]),
    tracks,
    schedule: [
      { goal: "g/overdue", cycle: "c/early" },
      { goal: "g/done", cycle: "c/early" },
    ],
    dues: [
      { goal: "g/overdue", due: wall("2026-12-12T17:00:00") },
      { goal: "g/done", due: wall("2026-12-12T17:00:00") },
    ],
    goals,
    nowMs,
  });
  assert.equal(
    targets.some((row) => row.kind === "cycle" && row.cycle === "c/early"),
    true,
  );
  assert.equal(
    targets.some((row) => row.kind === "goal" && row.goal === "g/overdue"),
    true,
  );
  assert.equal(
    targets.some((row) => row.kind === "goal" && row.goal === "g/done"),
    false,
  );
});

test("directional UB trackers stay left of a matching Now edge tick", () => {
  const nowTick: { readonly x: number; readonly direction: "up" | "down" } = {
    x: 240,
    direction: "up",
  };
  const pinX = ubTrackerPinX({
    direction: "up",
    basePinX: 236,
    nowTick,
  });
  const ubRight = pinX + UB_BADGE_HALF;
  const nowLeft = nowTick.x - NOW_TICK_HALF;
  assert.equal(ubRight + UB_NOW_LANE_GAP <= nowLeft, true);

  const downTick: { readonly x: number; readonly direction: "up" | "down" } = {
    x: 240,
    direction: "down",
  };
  const downPin = ubTrackerPinX({
    direction: "down",
    basePinX: 236,
    nowTick: downTick,
  });
  assert.equal(
    downPin + UB_BADGE_HALF + UB_NOW_LANE_GAP <= downTick.x - NOW_TICK_HALF,
    true,
  );

  const otherEdge = ubTrackerPinX({
    direction: "up",
    basePinX: 236,
    nowTick: downTick,
  });
  assert.equal(otherEdge, 236);

  const here = ubTrackerPinX({
    direction: "here",
    basePinX: 236,
    nowTick,
  });
  assert.equal(here, 236);
});

test("plan tint slots follow plan identity", () => {
  const first = planAccentSlot("plan/alpha");
  const again = planAccentSlot("plan/alpha");
  assert.equal(first, again);
  assert.equal(first >= 0 && first < PLAN_ACCENT_IDS.length, true);
  const slots = new Set(
    ["plan/a", "plan/b", "plan/c", "plan/d", "plan/e", "plan/f"].map((id) =>
      planAccentSlot(id),
    ),
  );
  assert.equal(slots.size > 1, true);
});
