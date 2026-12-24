import assert from "node:assert/strict";
import { test } from "node:test";
import type { GoalRecord } from "../../src/domain/goals.ts";
import {
  canFinishCycle,
  cycleNotesOf,
  emptyReviewPlanNotes,
  replaceRemarkInList,
  reviewBuckets,
  reviewOccupantLines,
  withCycleOutcome,
  withFinishedCycle,
} from "../../src/domain/review.ts";

test("reviewBuckets orders unfinished then finished completed before cancelled", () => {
  const occupants: readonly GoalRecord[] = [
    { id: "c", title: "C", description: "", state: "cancelled" },
    { id: "a", title: "A", description: "", state: "needsAction" },
    { id: "b", title: "B", description: "", state: "completed" },
    { id: "d", title: "D", description: "", state: "inProgress" },
  ];
  const buckets = reviewBuckets(occupants);
  assert.deepEqual(
    buckets.unfinished.map((goal) => goal.id),
    ["d", "a"],
  );
  assert.deepEqual(
    buckets.finished.map((goal) => goal.id),
    ["b", "c"],
  );
});

test("reviewOccupantLines keeps grandchildren under occupant parents", () => {
  const occupants: readonly GoalRecord[] = [
    { id: "root", title: "Root", description: "", state: "needsAction" },
    { id: "child", title: "Child", description: "", state: "needsAction" },
    { id: "grand", title: "Grand", description: "", state: "needsAction" },
  ];
  const lines = reviewOccupantLines({
    occupants,
    parents: [
      { child: "child", parent: "root" },
      { child: "grand", parent: "child" },
    ],
  });
  assert.deepEqual(
    lines.map((line) => [line.goal.id, line.depth]),
    [
      ["root", 0],
      ["child", 1],
      ["grand", 2],
    ],
  );
});

test("canFinishCycle requires outcome and no unfinished goals", () => {
  assert.equal(
    canFinishCycle({
      outcome: "",
      unfinishedCount: 0,
      alreadyFinished: false,
    }),
    false,
  );
  assert.equal(
    canFinishCycle({
      outcome: "Learned X",
      unfinishedCount: 1,
      alreadyFinished: false,
    }),
    false,
  );
  assert.equal(
    canFinishCycle({
      outcome: "Learned X",
      unfinishedCount: 0,
      alreadyFinished: false,
    }),
    true,
  );
  assert.equal(
    canFinishCycle({
      outcome: "Learned X",
      unfinishedCount: 0,
      alreadyFinished: true,
    }),
    false,
  );
});

test("replaceRemarkInList keeps timestamp and later remarks in order", () => {
  const remarks = [
    { atMs: 10, text: "first" },
    { atMs: 20, text: "second" },
    { atMs: 30, text: "third" },
  ];
  const next = replaceRemarkInList({
    remarks,
    previous: { atMs: 20, text: "second" },
    text: "revised",
  });
  assert.deepEqual(next, [
    { atMs: 10, text: "first" },
    { atMs: 20, text: "revised" },
    { atMs: 30, text: "third" },
  ]);
});

test("withFinishedCycle marks a cycle finished after outcome", () => {
  let notes = emptyReviewPlanNotes();
  notes = withCycleOutcome(notes, "cycle-1", "Ship it");
  notes = withFinishedCycle(notes, "cycle-1");
  const row = cycleNotesOf(notes, "cycle-1");
  assert.equal(row.outcome, "Ship it");
  assert.equal(row.finished, true);
});
