import assert from "node:assert/strict";
import { test } from "node:test";
import {
  scheduleHasTension,
  scheduleTension,
} from "../../src/domain/schedule-tension.ts";
import type { WireTrackRow } from "../../src/domain/tracks.ts";

const zone = "Europe/Berlin";

function wall(local: string) {
  return { wall: { local, timeZone: zone } };
}

const tracks: readonly WireTrackRow[] = [
  {
    track: "track/week",
    cycles: [
      {
        cycle: "cycle/now",
        interval: {
          startTime: wall("2026-12-14T00:00:00"),
          endTime: wall("2026-12-21T00:00:00"),
        },
      },
      {
        cycle: "cycle/later",
        interval: {
          startTime: wall("2026-12-21T00:00:00"),
          endTime: wall("2026-12-28T00:00:00"),
        },
      },
    ],
  },
];

test("a due before the cycle starts is past-due tension", () => {
  const tension = scheduleTension({
    goal: "goal/ship",
    cycle: "cycle/later",
    tracks,
    schedule: [],
    dues: [{ goal: "goal/ship", due: wall("2026-12-19T12:00:00") }],
    blocks: [],
  });
  assert.equal(tension.pastDue, true);
  assert.equal(scheduleHasTension(tension), true);
});

test("a due inside the cycle is not past-due tension", () => {
  const tension = scheduleTension({
    goal: "goal/ship",
    cycle: "cycle/now",
    tracks,
    schedule: [],
    dues: [{ goal: "goal/ship", due: wall("2026-12-16T12:00:00") }],
    blocks: [],
  });
  assert.equal(tension.pastDue, false);
});

test("scheduling a blocked goal before its blocker is dependency tension", () => {
  const tension = scheduleTension({
    goal: "goal/blocked",
    cycle: "cycle/now",
    tracks,
    schedule: [{ goal: "goal/blocker", cycle: "cycle/later" }],
    dues: [],
    blocks: [{ blocker: "goal/blocker", blocked: "goal/blocked" }],
  });
  assert.equal(tension.blockedBeforeBlocker, true);
});

test("a goal with no due and no inverted blocks has no tension", () => {
  const tension = scheduleTension({
    goal: "goal/ok",
    cycle: "cycle/now",
    tracks,
    schedule: [],
    dues: [],
    blocks: [],
  });
  assert.equal(scheduleHasTension(tension), false);
});
