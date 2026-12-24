import assert from "node:assert/strict";
import { test } from "node:test";
import { queuedGoalIdsFromMutations } from "../../src/domain/queued.ts";

test("queued mutations collect goal ids and ignore track-only writes", () => {
  const ids = queuedGoalIdsFromMutations([
    {
      kind: "setGoal",
      goal: "g1",
      title: "Carry",
      description: "",
    },
    {
      kind: "addTrack",
      track: "t1",
      index: 0,
    },
    {
      kind: "bulk",
      commands: [
        {
          kind: "setDue",
          goal: "g2",
          due: {
            wall: { local: "2026-12-24T09:00:00", timeZone: "Europe/Berlin" },
          },
        },
      ],
    },
  ]);
  assert.equal(ids.has("g1"), true);
  assert.equal(ids.has("g2"), true);
  assert.equal(ids.size, 2);
});
