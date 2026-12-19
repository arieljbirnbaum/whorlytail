import assert from "node:assert/strict";
import { test } from "node:test";
import type { DependencyEdge } from "../../src/domain/dependencies.ts";
import {
  type DoLayoutInput,
  dependencyDepths,
  findCurrentCycles,
  initialDoExperiments,
  layoutDo,
} from "../../src/domain/do.ts";
import type { GoalRecord, GoalState } from "../../src/domain/goals.ts";
import type { WireTrackRow } from "../../src/domain/tracks.ts";

const nowMs = Date.parse("2026-12-12T12:00:00.000Z");
const track = "track-1";
const cycle = "cycle-1";
const previousCycle = "cycle-0";

const tracks: readonly WireTrackRow[] = [
  {
    track,
    cycles: [
      {
        cycle: previousCycle,
        interval: {
          startTime: {
            fixed: {
              instant: "2026-12-01T00:00:00.000Z",
              timeZone: "UTC",
            },
          },
          endTime: {
            fixed: {
              instant: "2026-12-08T00:00:00.000Z",
              timeZone: "UTC",
            },
          },
        },
      },
      {
        cycle,
        interval: {
          startTime: {
            fixed: {
              instant: "2026-12-08T00:00:00.000Z",
              timeZone: "UTC",
            },
          },
          endTime: {
            fixed: {
              instant: "2026-12-15T00:00:00.000Z",
              timeZone: "UTC",
            },
          },
        },
      },
    ],
  },
];

test("finds the current cycle on each track", () => {
  const current = findCurrentCycles(tracks, nowMs);
  assert.deepEqual(
    current.map((item) => item.cycle),
    [cycle],
  );
});

test("dependency depth counts steps from being unblocked", () => {
  const goals = goalMap([
    goal("a", "needsAction"),
    goal("b", "needsAction"),
    goal("c", "needsAction"),
  ]);
  const blocks = [edge("a", "b"), edge("b", "c")];
  const depths = dependencyDepths(
    goals,
    blocks,
    new Map([
      ["a", "needsAction"],
      ["b", "needsAction"],
      ["c", "needsAction"],
    ]),
  );
  assert.equal(depths.get("a"), 0);
  assert.equal(depths.get("b"), 1);
  assert.equal(depths.get("c"), 2);
});

test("places actionable, blocked, and finished goals into bands", () => {
  const layout = layoutDo(
    input({
      goals: goalMap([
        goal("ready", "needsAction"),
        goal("blocked", "needsAction"),
        goal("deep", "needsAction"),
        goal("done", "completed"),
        goal("active", "inProgress"),
      ]),
      blocks: [edge("ready", "blocked"), edge("blocked", "deep")],
      schedule: [{ goal: "ready", cycle }],
      dues: [
        {
          goal: "ready",
          due: {
            fixed: { instant: "2026-12-10T00:00:00.000Z", timeZone: "UTC" },
          },
        },
      ],
    }),
  );
  const byGoal = placementsByGoal(layout);
  assert.equal(byGoal.get("done")?.band.kind, "past");
  assert.equal(byGoal.get("ready")?.band.kind, "now");
  assert.equal(byGoal.get("ready")?.inCurrentCycle, true);
  assert.equal(byGoal.get("ready")?.overdue, true);
  assert.equal(byGoal.get("ready")?.prominence, "full");
  assert.equal(byGoal.get("active")?.band.kind, "now");
  assert.equal(byGoal.get("blocked")?.band.kind, "next");
  const deep = byGoal.get("deep");
  assert.equal(deep?.band.kind, "further");
  assert.equal(deep?.depth, 2);
});

test("Later keeps nearer blocked goals ahead of deeper ones when the band overflows", () => {
  const overflow = input({
    goals: goalMap([
      goal("ready", "needsAction"),
      goal("next", "needsAction"),
      goal("later-a", "needsAction"),
      goal("later-b", "needsAction"),
      goal("later-c", "needsAction"),
      goal("later-deep", "needsAction"),
    ]),
    blocks: [
      edge("ready", "next"),
      edge("next", "later-a"),
      edge("next", "later-b"),
      edge("next", "later-c"),
      edge("later-a", "later-deep"),
    ],
    experiments: {
      ...initialDoExperiments(),
      detailBudget: "oneGoalThenSignpost",
    },
    viewportHeightPx: 320,
    rowHeightPx: 80,
  });
  const layout = layoutDo(overflow);
  const furtherBands = layout.bands.filter(
    (band) => band.band.kind === "further",
  );
  assert.equal(furtherBands.length, 1);
  const later = furtherBands[0];
  assert.ok(later);
  assert.deepEqual(
    later.shown.map((row) => row.goal),
    ["later-a"],
  );
  assert.deepEqual(
    later.hidden.map((row) => row.goal),
    ["later-b", "later-c", "later-deep"],
  );
  assert.equal(later.signpost?.label, "3 more later");
  const opened = layoutDo({
    ...overflow,
    expandedBandKeys: new Set(["further"]),
  });
  const openLater = opened.bands.find((band) => band.band.kind === "further");
  assert.deepEqual(
    openLater?.shown.map((row) => row.goal),
    ["later-a", "later-b", "later-c", "later-deep"],
  );
  assert.equal(openLater?.signpost, null);
});

test("keeps an in-progress goal in Now when it still has unfinished requirements", () => {
  const layout = layoutDo(
    input({
      goals: goalMap([
        goal("child", "needsAction"),
        goal("parent", "inProgress"),
      ]),
      blocks: [edge("child", "parent")],
    }),
  );
  const parent = placementsByGoal(layout).get("parent");
  assert.equal(parent?.band.kind, "now");
  assert.equal(parent?.rowKind, "inProgressBlocked");
});

test("current-cycle goals take full prominence ahead of quiet Now rows", () => {
  const layout = layoutDo(
    input({
      goals: goalMap([
        goal("in-cycle", "needsAction"),
        goal("quiet", "needsAction"),
        goal("also-quiet", "needsAction"),
      ]),
      schedule: [{ goal: "in-cycle", cycle }],
      experiments: {
        ...initialDoExperiments(),
        bandOrder: "cycleThenDue",
        detailBudget: "oneGoalThenSignpost",
      },
      viewportHeightPx: 320,
      rowHeightPx: 80,
    }),
  );
  const now = layout.bands.find((band) => band.band.kind === "now");
  assert.ok(now);
  assert.equal(now?.shown[0]?.goal, "in-cycle");
  assert.equal(now?.shown.length, 1);
  assert.equal(now?.signpost?.label, "2 more you could start");
});

test("finished-parent close-out experiment marks the parent row", () => {
  const layout = layoutDo(
    input({
      goals: goalMap([
        goal("child", "completed"),
        goal("parent", "needsAction"),
      ]),
      parents: [{ child: "child", parent: "parent" }],
      blocks: [edge("child", "parent")],
      experiments: {
        ...initialDoExperiments(),
        finishedParent: "closeOut",
      },
    }),
  );
  assert.equal(placementsByGoal(layout).get("parent")?.rowKind, "closeOut");
  assert.equal(placementsByGoal(layout).get("parent")?.band.kind, "now");
});

test("finished-parent behind-signpost folds the parent into Now's signpost", () => {
  const layout = layoutDo(
    input({
      goals: goalMap([
        goal("child", "completed"),
        goal("parent", "needsAction"),
        goal("start", "needsAction"),
      ]),
      parents: [{ child: "child", parent: "parent" }],
      blocks: [edge("child", "parent")],
      experiments: {
        ...initialDoExperiments(),
        finishedParent: "behindSignpost",
        detailBudget: "oneGoalThenSignpost",
      },
      viewportHeightPx: 800,
      rowHeightPx: 80,
    }),
  );
  const now = layout.bands.find((band) => band.band.kind === "now");
  assert.ok(now);
  assert.ok(now?.shown.some((row) => row.goal === "start"));
  assert.ok(now?.hidden.some((row) => row.goal === "parent"));
});

test("opening a signpost reveals the hidden rows in that band", () => {
  const base = input({
    goals: goalMap([
      goal("a", "needsAction"),
      goal("b", "needsAction"),
      goal("c", "needsAction"),
    ]),
    experiments: {
      ...initialDoExperiments(),
      detailBudget: "oneGoalThenSignpost",
    },
    viewportHeightPx: 320,
    rowHeightPx: 80,
  });
  const closed = layoutDo(base);
  const now = closed.bands.find((band) => band.band.kind === "now");
  assert.ok(now);
  assert.equal(now?.shown.length, 1);
  assert.equal(now?.hidden.length, 2);
  const opened = layoutDo({
    ...base,
    expandedBandKeys: new Set(["now"]),
  });
  const openNow = opened.bands.find((band) => band.band.kind === "now");
  assert.equal(openNow?.shown.length, 3);
  assert.equal(openNow?.signpost, null);
});

function input(
  overrides: Partial<DoLayoutInput> & {
    readonly goals: ReadonlyMap<string, GoalRecord>;
  },
): DoLayoutInput {
  return {
    goals: overrides.goals,
    blocks: overrides.blocks ?? [],
    parents: overrides.parents ?? [],
    tracks: overrides.tracks ?? tracks,
    schedule: overrides.schedule ?? [],
    dues: overrides.dues ?? [],
    nowMs: overrides.nowMs ?? nowMs,
    timeZone: overrides.timeZone ?? "UTC",
    viewportHeightPx: overrides.viewportHeightPx ?? 800,
    rowHeightPx: overrides.rowHeightPx ?? 72,
    shortPastCount: overrides.shortPastCount ?? 3,
    experiments: overrides.experiments ?? initialDoExperiments(),
    expandedBandKeys: overrides.expandedBandKeys ?? new Set(),
  };
}

function placementsByGoal(layout: ReturnType<typeof layoutDo>) {
  const map = new Map<string, (typeof layout.bands)[number]["shown"][number]>();
  for (const band of layout.bands) {
    for (const row of band.shown) map.set(row.goal, row);
    for (const row of band.hidden) map.set(row.goal, row);
  }
  return map;
}

function goalMap(records: readonly GoalRecord[]): Map<string, GoalRecord> {
  return new Map(records.map((record) => [record.id, record]));
}

function goal(id: string, state: GoalState): GoalRecord {
  return { id, state, title: id, description: "" };
}

function edge(blocker: string, blocked: string): DependencyEdge {
  return { blocker, blocked };
}
