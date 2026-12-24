import assert from "node:assert/strict";
import { test } from "node:test";
import { initialDoExperiments, layoutDo } from "../../src/domain/do.ts";
import {
  focusNeighbors,
  layoutFocusBands,
  layoutFocusLanes,
  nextCycleForPunt,
  reviewableCycles,
} from "../../src/domain/focus.ts";
import type { GoalRecord } from "../../src/domain/goals.ts";
import type { WireTrackRow } from "../../src/domain/tracks.ts";

const nowMs = Date.parse("2026-12-12T12:00:00.000Z");

const tracks: readonly WireTrackRow[] = [
  {
    track: "track-1",
    cycles: [
      {
        cycle: "cycle-past",
        interval: {
          startTime: {
            fixed: { instant: "2026-12-01T00:00:00.000Z", timeZone: "UTC" },
          },
          endTime: {
            fixed: { instant: "2026-12-08T00:00:00.000Z", timeZone: "UTC" },
          },
        },
      },
      {
        cycle: "cycle-now",
        interval: {
          startTime: {
            fixed: { instant: "2026-12-08T00:00:00.000Z", timeZone: "UTC" },
          },
          endTime: {
            fixed: { instant: "2026-12-15T00:00:00.000Z", timeZone: "UTC" },
          },
        },
      },
      {
        cycle: "cycle-next",
        interval: {
          startTime: {
            fixed: { instant: "2026-12-15T00:00:00.000Z", timeZone: "UTC" },
          },
          endTime: {
            fixed: { instant: "2026-12-22T00:00:00.000Z", timeZone: "UTC" },
          },
        },
      },
    ],
  },
];

test("Now keeps only current-cycle goals when a current cycle exists", () => {
  const layout = layoutDo({
    goals: new Map<string, GoalRecord>([
      [
        "in-cycle",
        {
          id: "in-cycle",
          title: "In cycle",
          description: "",
          state: "needsAction",
        },
      ],
      [
        "quiet",
        {
          id: "quiet",
          title: "Quiet",
          description: "",
          state: "needsAction",
        },
      ],
    ]),
    blocks: [],
    parents: [],
    tracks,
    schedule: [{ goal: "in-cycle", cycle: "cycle-now" }],
    dues: [],
    nowMs,
    timeZone: "UTC",
    viewportHeightPx: 800,
    rowHeightPx: 72,
    shortPastCount: 5,
    experiments: initialDoExperiments(),
    expandedBandKeys: new Set(),
  });
  const focused = layoutFocusBands(layout);
  const now = focused.bands.find((band) => band.band.kind === "now");
  const later = focused.bands.find((band) => band.band.kind === "further");
  assert.deepEqual(
    now?.shown.map((row) => row.goal),
    ["in-cycle"],
  );
  assert.equal(
    [...(now?.shown ?? []), ...(now?.hidden ?? [])].some(
      (row) => row.goal === "quiet",
    ),
    false,
  );
  const quiet = [...(later?.shown ?? []), ...(later?.hidden ?? [])].find(
    (row) => row.goal === "quiet",
  );
  assert.equal(quiet?.band.kind, "further");
});

test("Later omits unfinished goals that sit on an ended cycle", () => {
  const layout = layoutDo({
    goals: new Map<string, GoalRecord>([
      [
        "in-cycle",
        {
          id: "in-cycle",
          title: "In cycle",
          description: "",
          state: "needsAction",
        },
      ],
      [
        "ended",
        {
          id: "ended",
          title: "Ended leftover",
          description: "",
          state: "needsAction",
        },
      ],
      [
        "quiet",
        {
          id: "quiet",
          title: "Quiet",
          description: "",
          state: "needsAction",
        },
      ],
    ]),
    blocks: [],
    parents: [],
    tracks,
    schedule: [
      { goal: "in-cycle", cycle: "cycle-now" },
      { goal: "ended", cycle: "cycle-past" },
    ],
    dues: [],
    nowMs,
    timeZone: "UTC",
    viewportHeightPx: 800,
    rowHeightPx: 72,
    shortPastCount: 5,
    experiments: initialDoExperiments(),
    expandedBandKeys: new Set(),
  });
  const focused = layoutFocusBands(layout);
  const later = focused.bands.find((band) => band.band.kind === "further");
  const laterGoals = [...(later?.shown ?? []), ...(later?.hidden ?? [])].map(
    (row) => row.goal,
  );
  assert.equal(laterGoals.includes("ended"), false);
  assert.equal(laterGoals.includes("quiet"), true);
  const now = focused.bands.find((band) => band.band.kind === "now");
  const nowGoals = [...(now?.shown ?? []), ...(now?.hidden ?? [])].map(
    (row) => row.goal,
  );
  assert.equal(nowGoals.includes("ended"), false);
});

test("reviewable cycles are ended cycles newest-first", () => {
  const goals = new Map<string, GoalRecord>([
    [
      "goal-a",
      {
        id: "goal-a",
        title: "A",
        description: "",
        state: "needsAction",
      },
    ],
  ]);
  const found = reviewableCycles({
    tracks,
    schedule: [{ goal: "goal-a", cycle: "cycle-past" }],
    goals,
    nowMs,
    finishedCycles: new Set(),
  });
  assert.equal(found.length, 1);
  assert.equal(found[0]?.cycle, "cycle-past");
  assert.equal(found[0]?.unfinishedCount, 1);
});

test("reviewable cycles omit finished cycles", () => {
  const goals = new Map<string, GoalRecord>([
    [
      "goal-a",
      {
        id: "goal-a",
        title: "A",
        description: "",
        state: "completed",
      },
    ],
  ]);
  const found = reviewableCycles({
    tracks,
    schedule: [{ goal: "goal-a", cycle: "cycle-past" }],
    goals,
    nowMs,
    finishedCycles: new Set(["cycle-past"]),
  });
  assert.equal(found.length, 0);
});

test("nextCycleForPunt prefers the next future cycle", () => {
  assert.equal(
    nextCycleForPunt({
      tracks,
      nowMs,
      fromCycle: "cycle-now",
    }),
    "cycle-next",
  );
});

test("focusNeighbors lists blockers parents and children", () => {
  const goals = new Map<string, GoalRecord>([
    ["a", { id: "a", title: "A", description: "", state: "needsAction" }],
    ["b", { id: "b", title: "B", description: "", state: "needsAction" }],
    ["c", { id: "c", title: "C", description: "", state: "needsAction" }],
  ]);
  const neighbors = focusNeighbors({
    goal: "b",
    goals,
    blocks: [{ blocker: "a", blocked: "b" }],
    parents: [{ child: "b", parent: "c" }],
  });
  assert.deepEqual(
    neighbors.map((item) => `${item.kind}:${item.goal}`),
    ["blockedBy:a", "parent:c"],
  );
});

test("Focus lanes keep Finished Unfinished Now Next Later order", () => {
  const goals = new Map<string, GoalRecord>([
    [
      "done",
      {
        id: "done",
        title: "Done",
        description: "",
        state: "completed",
      },
    ],
    [
      "overdue",
      {
        id: "overdue",
        title: "Overdue",
        description: "",
        state: "needsAction",
      },
    ],
    [
      "in-cycle",
      {
        id: "in-cycle",
        title: "In cycle",
        description: "",
        state: "needsAction",
      },
    ],
    [
      "blocked",
      {
        id: "blocked",
        title: "Blocked",
        description: "",
        state: "needsAction",
      },
    ],
    [
      "quiet",
      {
        id: "quiet",
        title: "Quiet",
        description: "",
        state: "needsAction",
      },
    ],
  ]);
  const layout = layoutDo({
    goals,
    blocks: [{ blocker: "in-cycle", blocked: "blocked" }],
    parents: [],
    tracks,
    schedule: [
      { goal: "done", cycle: "cycle-now" },
      { goal: "overdue", cycle: "cycle-now" },
      { goal: "in-cycle", cycle: "cycle-now" },
      { goal: "blocked", cycle: "cycle-now" },
    ],
    dues: [
      {
        goal: "overdue",
        due: {
          fixed: { instant: "2026-12-10T00:00:00.000Z", timeZone: "UTC" },
        },
      },
    ],
    nowMs,
    timeZone: "UTC",
    viewportHeightPx: 800,
    rowHeightPx: 72,
    shortPastCount: 5,
    experiments: initialDoExperiments(),
    expandedBandKeys: new Set(),
  });
  const unfinishedCycles = reviewableCycles({
    tracks,
    schedule: [{ goal: "overdue", cycle: "cycle-past" }],
    goals,
    nowMs,
    finishedCycles: new Set(),
  });
  const lanes = layoutFocusLanes({ layout, unfinishedCycles });
  assert.deepEqual(
    lanes.finished.map((row) => row.goal),
    ["done"],
  );
  assert.equal(
    lanes.unfinished.some((row) => row.goal === "overdue"),
    true,
  );
  assert.equal(
    lanes.now.some((row) => row.goal === "in-cycle"),
    true,
  );
  assert.equal(
    lanes.next.some((row) => row.goal === "blocked"),
    true,
  );
  assert.equal(
    lanes.later.some((row) => row.goal === "quiet"),
    true,
  );
  assert.equal(lanes.empty, false);
});

test("Focus unfinished lane keeps non-overdue goals from an ended cycle", () => {
  const goals = new Map<string, GoalRecord>([
    [
      "ended",
      {
        id: "ended",
        title: "Ended leftover",
        description: "",
        state: "needsAction",
      },
    ],
  ]);
  const layout = layoutDo({
    goals,
    blocks: [],
    parents: [],
    tracks,
    schedule: [{ goal: "ended", cycle: "cycle-past" }],
    dues: [],
    nowMs,
    timeZone: "UTC",
    viewportHeightPx: 800,
    rowHeightPx: 72,
    shortPastCount: 5,
    experiments: initialDoExperiments(),
    expandedBandKeys: new Set(),
  });
  const lanes = layoutFocusLanes({
    layout,
    unfinishedCycles: reviewableCycles({
      tracks,
      schedule: [{ goal: "ended", cycle: "cycle-past" }],
      goals,
      nowMs,
      finishedCycles: new Set(),
    }),
  });
  assert.equal(
    lanes.unfinished.some((row) => row.goal === "ended"),
    true,
  );
  assert.equal(
    lanes.later.some((row) => row.goal === "ended"),
    false,
  );
  assert.equal(
    lanes.now.some((row) => row.goal === "ended"),
    false,
  );
});

test("Focus row order places dated goals before undated goals", () => {
  const goals = new Map<string, GoalRecord>([
    [
      "late",
      { id: "late", title: "Late", description: "", state: "needsAction" },
    ],
    [
      "soon",
      { id: "soon", title: "Soon", description: "", state: "needsAction" },
    ],
    [
      "open",
      { id: "open", title: "Open", description: "", state: "needsAction" },
    ],
  ]);
  const layout = layoutDo({
    goals,
    blocks: [],
    parents: [],
    tracks,
    schedule: [
      { goal: "late", cycle: "cycle-now" },
      { goal: "soon", cycle: "cycle-now" },
      { goal: "open", cycle: "cycle-now" },
    ],
    dues: [
      {
        goal: "late",
        due: {
          fixed: { instant: "2026-12-20T00:00:00.000Z", timeZone: "UTC" },
        },
      },
      {
        goal: "soon",
        due: {
          fixed: { instant: "2026-12-13T00:00:00.000Z", timeZone: "UTC" },
        },
      },
    ],
    nowMs,
    timeZone: "UTC",
    viewportHeightPx: 800,
    rowHeightPx: 72,
    shortPastCount: 5,
    experiments: initialDoExperiments(),
    expandedBandKeys: new Set(),
  });
  const lanes = layoutFocusLanes({ layout, unfinishedCycles: [] });
  assert.deepEqual(
    lanes.now.map((row) => row.goal),
    ["soon", "late", "open"],
  );
});

test("empty Focus lanes stay empty when no goals or reviewable cycles exist", () => {
  const lanes = layoutFocusLanes({
    layout: { currentCycles: [], bands: [] },
    unfinishedCycles: [],
  });
  assert.equal(lanes.empty, true);
});
