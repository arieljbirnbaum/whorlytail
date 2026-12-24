import assert from "node:assert/strict";
import { test } from "node:test";
import {
  chronometerMobileTrackLabel,
  chronometerTrackLabel,
  cyclePlaceLabel,
  cycleSpanLabel,
  dueTetherLabel,
  formatNowClock,
  formatNowLabel,
  formatRhythmLabel,
  formatShortInstant,
  formatTrackScaleLabel,
  goalStateLabel,
  goalTitleIsUntitled,
  goalTitleLabel,
  remainingTimeLabel,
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
  assert.equal(goalTitleIsUntitled(""), true);
  assert.equal(goalTitleIsUntitled("   "), true);
  assert.equal(goalTitleIsUntitled("Ship"), false);
});

test("remaining time uses compact day and hour units", () => {
  const now = Date.parse("2026-12-18T12:00:00.000Z");
  assert.equal(
    remainingTimeLabel({
      endMs: now + 13 * dayMs,
      nowMs: now,
    }),
    "13d",
  );
  assert.equal(
    remainingTimeLabel({
      endMs: now + 2 * dayMs + 4 * 60 * 60 * 1000,
      nowMs: now,
    }),
    "2d 4h",
  );
});

test("chronometer headings read as quarter, month, and week span", () => {
  assert.equal(
    chronometerTrackLabel({
      startMs: Date.parse("2026-10-01T00:00:00.000Z"),
      endMs: Date.parse("2027-01-01T00:00:00.000Z"),
      timeZone: "UTC",
    }),
    "Q4",
  );
  assert.equal(
    chronometerTrackLabel({
      startMs: Date.parse("2026-12-01T00:00:00.000Z"),
      endMs: Date.parse("2027-01-01T00:00:00.000Z"),
      timeZone: "UTC",
    }),
    "Dec",
  );
  assert.equal(
    chronometerTrackLabel({
      startMs: Date.parse("2026-12-15T00:00:00.000Z"),
      endMs: Date.parse("2026-12-22T00:00:00.000Z"),
      timeZone: "UTC",
    }),
    "15–21 Dec",
  );
  assert.equal(
    chronometerMobileTrackLabel({
      startMs: Date.parse("2026-12-01T00:00:00.000Z"),
      endMs: Date.parse("2027-01-01T00:00:00.000Z"),
      rhythmMs: 31 * dayMs,
      timeZone: "UTC",
    }),
    "Dec 2026",
  );
});

test("overdue goals tether to the original due day", () => {
  assert.equal(
    dueTetherLabel({
      dueMs: Date.parse("2026-12-16T00:00:00.000Z"),
      nowMs: Date.parse("2026-12-18T12:00:00.000Z"),
      timeZone: "UTC",
    }),
    "Due 16 Dec · 2d overdue",
  );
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
        cycles: [weekCycle("cycle/week", start)],
      },
      timeZone: "UTC",
    }),
    "Week of 15 Dec",
  );
});

test("multi-cycle track headings use one overall date span", () => {
  const first = Date.parse("2026-12-01T00:00:00.000Z");
  const second = Date.parse("2026-12-15T00:00:00.000Z");
  assert.equal(
    trackHeading({
      track: {
        track: "track/span",
        cycles: [
          fortnightCycle("cycle/a", first),
          fortnightCycle("cycle/b", second),
        ],
      },
      timeZone: "UTC",
    }),
    "1 Dec – 29 Dec",
  );
});

test("tracks whose cycles cannot be dated say so", () => {
  assert.equal(
    trackHeading({
      track: {
        track: "track/undated",
        cycles: [
          {
            cycle: "cycle/bad",
            interval: {
              startTime: {
                wall: { local: "not-a-stamp", timeZone: "UTC" },
              },
              endTime: {
                wall: { local: "also-bad", timeZone: "UTC" },
              },
            },
          },
        ],
      },
      timeZone: "UTC",
    }),
    "Undated cycles",
  );
});

test("unresolvable cycles do not pull a track heading to 1970", () => {
  const start = Date.parse("2026-12-15T00:00:00.000Z");
  assert.equal(
    trackHeading({
      track: {
        track: "track/mixed",
        cycles: [
          {
            cycle: "cycle/bad",
            interval: {
              startTime: {
                wall: { local: "not-a-stamp", timeZone: "UTC" },
              },
              endTime: {
                wall: { local: "also-bad", timeZone: "UTC" },
              },
            },
          },
          weekCycle("cycle/week", start),
        ],
      },
      timeZone: "UTC",
    }),
    "Week of 15 Dec",
  );
});

test("now label uses the plan-timezone day", () => {
  assert.equal(
    formatNowLabel({
      instantMs: Date.parse("2026-12-18T08:00:00.000Z"),
      timeZone: "Europe/Berlin",
    }),
    "Now · 18 Dec",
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

function weekCycle(cycle: string, startMs: number) {
  return {
    cycle,
    interval: {
      startTime: {
        fixed: {
          instant: new Date(startMs).toISOString(),
          timeZone: "UTC",
        },
      },
      endTime: {
        fixed: {
          instant: new Date(startMs + weekMs).toISOString(),
          timeZone: "UTC",
        },
      },
    },
  };
}

function fortnightCycle(cycle: string, startMs: number) {
  return {
    cycle,
    interval: {
      startTime: {
        fixed: {
          instant: new Date(startMs).toISOString(),
          timeZone: "UTC",
        },
      },
      endTime: {
        fixed: {
          instant: new Date(startMs + 14 * dayMs).toISOString(),
          timeZone: "UTC",
        },
      },
    },
  };
}

test("short instants format in the plan time zone", () => {
  const ms = Date.parse("2026-12-15T12:00:00.000Z");
  const utc = formatShortInstant(ms, "UTC");
  const berlin = formatShortInstant(ms, "Europe/Berlin");
  assert.match(utc, /15 Dec/);
  assert.match(berlin, /15 Dec/);
  assert.match(utc, /12:00/);
  assert.match(berlin, /13:00/);
  assert.notEqual(utc, berlin);
  assert.equal(formatShortInstant(ms, "Not/AZone"), new Date(ms).toISOString());
});

test("now clock label uses local hours and minutes", () => {
  const ms = Date.parse("2026-12-15T12:04:00.000Z");
  assert.equal(
    formatNowClock({ instantMs: ms, timeZone: "UTC" }),
    "Now · 12:04",
  );
  assert.equal(
    formatNowClock({ instantMs: ms, timeZone: "Europe/Berlin" }),
    "Now · 13:04",
  );
});

test("track scale labels name the rhythm", () => {
  assert.equal(formatTrackScaleLabel(weekMs), "Weekly");
  assert.equal(formatTrackScaleLabel(dayMs), "Daily");
  assert.equal(formatTrackScaleLabel(6 * 60 * 60 * 1000), "Hourly");
  assert.equal(formatTrackScaleLabel(30 * dayMs), "Monthly");
  assert.equal(formatTrackScaleLabel(90 * dayMs), "Quarterly");
  assert.equal(formatTrackScaleLabel(365 * dayMs), "Yearly");
});
