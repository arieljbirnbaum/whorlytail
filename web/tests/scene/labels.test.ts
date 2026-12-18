import assert from "node:assert/strict";
import { test } from "node:test";
import {
  cyclePlaceLabel,
  cycleSpanLabel,
  goalStateLabel,
  trackLabel,
} from "../../src/ui/labels.ts";

const weekMs = 7 * 24 * 60 * 60 * 1000;

test("goal states use sentence labels", () => {
  assert.equal(goalStateLabel("needsAction"), "Needs action");
  assert.equal(goalStateLabel("inProgress"), "In progress");
  assert.equal(goalStateLabel("completed"), "Completed");
  assert.equal(goalStateLabel("cancelled"), "Cancelled");
});

test("tracks are numbered without raw ids", () => {
  assert.equal(trackLabel(0), "Track 1");
  assert.equal(trackLabel(2), "Track 3");
});

test("a week-long cycle reads as a week of the start day", () => {
  const start = Date.parse("2026-12-15T00:00:00.000Z");
  assert.equal(
    cycleSpanLabel({
      startMs: start,
      endMs: start + weekMs,
      timeZone: "UTC",
    }),
    "Week of 15 Dec",
  );
});

test("cycle places name the track and the span", () => {
  const start = Date.parse("2026-12-15T00:00:00.000Z");
  const label = cyclePlaceLabel({
    tracks: [
      {
        track: "track/60e62745",
        cycles: [
          {
            cycle: "cycle/42df3c56",
            interval: {
              startTime: {
                fixed: {
                  instant: new Date(start).toISOString(),
                  timeZone: "UTC",
                },
              },
              endTime: {
                fixed: {
                  instant: new Date(start + weekMs).toISOString(),
                  timeZone: "UTC",
                },
              },
            },
          },
        ],
      },
    ],
    cycle: "cycle/42df3c56",
    timeZone: "UTC",
  });
  assert.equal(label, "Track 1 · Week of 15 Dec");
});
