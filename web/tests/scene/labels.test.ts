import assert from "node:assert/strict";
import { test } from "node:test";
import {
  cyclePlaceLabel,
  cycleSpanLabel,
  formatRhythmLabel,
  goalStateLabel,
  goalTitleLabel,
  trackHeading,
} from "../../src/ui/labels.ts";

const weekMs = 7 * 24 * 60 * 60 * 1000;
const dayMs = 24 * 60 * 60 * 1000;

test("goal states use sentence labels", () => {
  assert.equal(goalStateLabel("needsAction"), "Needs action");
  assert.equal(goalStateLabel("inProgress"), "In progress");
  assert.equal(goalStateLabel("completed"), "Completed");
  assert.equal(goalStateLabel("cancelled"), "Cancelled");
});

test("untitled goals use a human placeholder", () => {
  assert.equal(goalTitleLabel(""), "Untitled goal");
  assert.equal(goalTitleLabel("   "), "Untitled goal");
  assert.equal(goalTitleLabel("Ship"), "Ship");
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

test("cycle places use the span without a track ordinal", () => {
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
  assert.equal(label, "Week of 15 Dec");
});

test("track headings follow cycle dates rather than ordinals", () => {
  const start = Date.parse("2026-12-15T00:00:00.000Z");
  assert.equal(
    trackHeading({
      track: { track: "track/empty", cycles: [] },
      timeZone: "UTC",
    }),
    "No cycles yet",
  );
  assert.equal(
    trackHeading({
      track: {
        track: "track/week",
        cycles: [
          {
            cycle: "cycle/week",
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
      timeZone: "UTC",
    }),
    "Week of 15 Dec",
  );
});

test("rhythm ticks use plan-timezone dates rather than UTC week codes", () => {
  const lateUtc = Date.parse("2026-12-14T23:00:00.000Z");
  assert.equal(
    formatRhythmLabel({
      instantMs: lateUtc,
      rhythmMs: weekMs,
      timeZone: "UTC",
    }),
    "14 Dec",
  );
  assert.equal(
    formatRhythmLabel({
      instantMs: lateUtc,
      rhythmMs: weekMs,
      timeZone: "Europe/Berlin",
    }),
    "15 Dec",
  );
  assert.equal(
    formatRhythmLabel({
      instantMs: Date.parse("2026-12-18T08:00:00.000Z"),
      rhythmMs: dayMs,
      timeZone: "Europe/Berlin",
    }),
    "Fri 18 Dec",
  );
});
