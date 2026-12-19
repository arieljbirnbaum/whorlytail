import assert from "node:assert/strict";
import { test } from "node:test";
import type { WireTrackRow } from "../../src/domain/tracks.ts";
import {
  layoutChronometer,
  orderedChronometerTracks,
} from "../../src/scene/chronometer-layout.ts";

const dayMs = 24 * 60 * 60 * 1000;
const nowMs = Date.parse("2026-12-19T08:00:00.000Z");

function interval(startIso: string, endIso: string) {
  return {
    startTime: { fixed: { instant: startIso, timeZone: "UTC" } },
    endTime: { fixed: { instant: endIso, timeZone: "UTC" } },
  };
}

const tracks: readonly WireTrackRow[] = [
  {
    track: "quarter",
    cycles: [
      {
        cycle: "q3",
        interval: interval(
          "2026-07-01T00:00:00.000Z",
          "2026-10-01T00:00:00.000Z",
        ),
      },
      {
        cycle: "q4",
        interval: interval(
          "2026-10-01T00:00:00.000Z",
          "2027-01-01T00:00:00.000Z",
        ),
      },
    ],
  },
  {
    track: "month",
    cycles: [
      {
        cycle: "nov",
        interval: interval(
          "2026-11-01T00:00:00.000Z",
          "2026-12-01T00:00:00.000Z",
        ),
      },
      {
        cycle: "dec",
        interval: interval(
          "2026-12-01T00:00:00.000Z",
          "2027-01-01T00:00:00.000Z",
        ),
      },
    ],
  },
  {
    track: "week",
    cycles: [
      {
        cycle: "prev-week",
        interval: interval(
          "2026-12-08T00:00:00.000Z",
          "2026-12-15T00:00:00.000Z",
        ),
      },
      {
        cycle: "this-week",
        interval: interval(
          "2026-12-15T00:00:00.000Z",
          "2026-12-22T00:00:00.000Z",
        ),
      },
      {
        cycle: "next-week",
        interval: interval(
          "2026-12-22T00:00:00.000Z",
          "2026-12-29T00:00:00.000Z",
        ),
      },
    ],
  },
];

test("chronometer tracks run coarser to finer", () => {
  const week = tracks.find((track) => track.track === "week");
  const quarter = tracks.find((track) => track.track === "quarter");
  const month = tracks.find((track) => track.track === "month");
  assert.ok(week !== undefined);
  assert.ok(quarter !== undefined);
  assert.ok(month !== undefined);
  if (week === undefined || quarter === undefined || month === undefined) {
    return;
  }
  const ordered = orderedChronometerTracks([week, quarter, month]);
  assert.deepEqual(
    ordered.map((track) => track.track),
    ["quarter", "month", "week"],
  );
  const layout = layoutChronometer({
    tracks: [week, quarter, month],
    nowMs,
    timeZone: "UTC",
    width: 220,
    height: 640,
  });
  assert.deepEqual(
    layout.tracks.map((track) => track.track),
    ["quarter", "month", "week"],
  );
  assert.deepEqual(
    layout.tracks.map((track) => track.tintIndex),
    [1, 2, 0],
  );
});

test("desktop chronometer places Now at each track's own height", () => {
  const layout = layoutChronometer({
    tracks,
    nowMs,
    timeZone: "UTC",
    width: 220,
    height: 640,
  });
  assert.equal(layout.orientation, "vertical");
  assert.deepEqual(
    layout.tracks.map((track) => track.heading),
    ["Q4", "Dec", "15–21 Dec"],
  );
  assert.equal(layout.tracks[0]?.remaining, "12d 16h");
  assert.equal(layout.tracks[1]?.remaining, "12d 16h");
  assert.equal(layout.tracks[2]?.remaining, "2d 16h");
  const nowYs = layout.tracks.map((track) => track.nowY);
  assert.equal(new Set(nowYs.map((value) => Math.round(value))).size > 1, true);
  assert.ok(layout.polyline.length >= 6);
  assert.equal(layout.nowAnchor?.y, layout.tracks[0]?.nowY);
  const xs = layout.tracks.map((track) => track.x);
  assert.equal(
    xs[0] !== undefined && xs[1] !== undefined && xs[0] < xs[1],
    true,
  );
  assert.deepEqual(
    layout.tracks.map((track) => track.tintIndex),
    [0, 1, 2],
  );
  const phases = layout.tracks.flatMap((track) =>
    track.cycles.map((cycle) => cycle.phase),
  );
  assert.equal(phases.includes("past"), true);
  assert.equal(phases.includes("present"), true);
  assert.equal(phases.includes("future"), true);
  const first = layout.tracks[0];
  const second = layout.tracks[1];
  assert.ok(first !== undefined);
  assert.ok(second !== undefined);
  if (first === undefined || second === undefined) return;
  const gutterJoin = layout.polyline.some(
    (point) => point.x === first.x + first.width && point.y === second.nowY,
  );
  assert.equal(gutterJoin, true);
});

test("mobile chronometer stays a horizontal strip", () => {
  const layout = layoutChronometer({
    tracks,
    nowMs,
    timeZone: "UTC",
    width: 390,
    height: 118,
  });
  assert.equal(layout.orientation, "horizontal");
  assert.equal(layout.tracks.length, 3);
  assert.equal(layout.tracks[0]?.remaining !== null, true);
  assert.equal(layout.polyline.length, 0);
  const weekCycle = layout.tracks[2]?.cycles[0];
  assert.ok(weekCycle !== undefined);
  if (weekCycle === undefined) return;
  assert.ok(weekCycle.elapsedFraction > 0.5);
  assert.ok(weekCycle.elapsedFraction < 0.8);
});

test("remaining time ticks with now", () => {
  const later = layoutChronometer({
    tracks,
    nowMs: nowMs + dayMs,
    timeZone: "UTC",
    width: 220,
    height: 640,
  });
  assert.equal(later.tracks[2]?.remaining, "1d 16h");
});
