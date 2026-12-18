import assert from "node:assert/strict";
import { test } from "node:test";
import type { GoalRecord } from "../../src/domain/goals.ts";
import {
  canFinishCycle,
  cycleNotesOf,
  emptyReviewPlanNotes,
  reviewBuckets,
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

test("withFinishedCycle marks a cycle finished after outcome", () => {
  let notes = emptyReviewPlanNotes();
  notes = withCycleOutcome(notes, "cycle-1", "Ship it");
  notes = withFinishedCycle(notes, "cycle-1");
  const row = cycleNotesOf(notes, "cycle-1");
  assert.equal(row.outcome, "Ship it");
  assert.equal(row.finished, true);
});
