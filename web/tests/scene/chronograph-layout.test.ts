import assert from "node:assert/strict";
import { test } from "node:test";
import type { GoalRecord } from "../../src/domain/goals.ts";
import type { WireTrackRow } from "../../src/domain/tracks.ts";
import {
  CHRONOGRAPH_MOBILE_DRAWER_PX,
  CHRONOGRAPH_MOBILE_INNER_PX,
  CHRONOGRAPH_MOBILE_OUTER_PX,
  chronographPeekFromDrag,
  chronographTrackWidth,
  layoutChronograph,
} from "../../src/scene/chronograph-layout.ts";

const nowMs = Date.parse("2026-12-16T12:00:00.000Z");

function interval(startIso: string, endIso: string) {
  return {
    startTime: { fixed: { instant: startIso, timeZone: "UTC" } },
    endTime: { fixed: { instant: endIso, timeZone: "UTC" } },
  };
}

const tracks: readonly WireTrackRow[] = [
  {
    track: "month",
    cycles: [
      {
        cycle: "month-now",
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
        cycle: "week-now",
        interval: interval(
          "2026-12-14T00:00:00.000Z",
          "2026-12-21T00:00:00.000Z",
        ),
      },
    ],
  },
  {
    track: "day",
    cycles: [
      {
        cycle: "day-now",
        interval: interval(
          "2026-12-16T00:00:00.000Z",
          "2026-12-17T00:00:00.000Z",
        ),
      },
    ],
  },
];

test("innermost Chronograph track stays widest at rest", () => {
  const inner = chronographTrackWidth({
    index: 2,
    total: 3,
    peek: 0,
    mobile: false,
    pulled: false,
  });
  const outer = chronographTrackWidth({
    index: 0,
    total: 3,
    peek: 0,
    mobile: false,
    pulled: false,
  });
  assert.equal(inner > outer, true);
});

test("fisheye peek widens coarser tracks more than the innermost track", () => {
  const restOuter = chronographTrackWidth({
    index: 0,
    total: 3,
    peek: 0,
    mobile: false,
    pulled: false,
  });
  const peekOuter = chronographTrackWidth({
    index: 0,
    total: 3,
    peek: 1,
    mobile: false,
    pulled: false,
  });
  const restInner = chronographTrackWidth({
    index: 2,
    total: 3,
    peek: 0,
    mobile: false,
    pulled: false,
  });
  const peekInner = chronographTrackWidth({
    index: 2,
    total: 3,
    peek: 1,
    mobile: false,
    pulled: false,
  });
  assert.equal(peekOuter - restOuter > peekInner - restInner, true);
});

test("mobile resting Chronograph keeps the innermost track widest", () => {
  const inner = chronographTrackWidth({
    index: 1,
    total: 2,
    peek: 0,
    mobile: true,
    pulled: false,
  });
  const outer = chronographTrackWidth({
    index: 0,
    total: 2,
    peek: 0,
    mobile: true,
    pulled: false,
  });
  assert.equal(inner, CHRONOGRAPH_MOBILE_INNER_PX);
  assert.equal(outer, CHRONOGRAPH_MOBILE_OUTER_PX);
});

test("peek drag clamps to the unit interval", () => {
  assert.equal(chronographPeekFromDrag({ startPeek: 0, deltaPx: -40 }), 0);
  assert.equal(chronographPeekFromDrag({ startPeek: 0, deltaPx: 90 }), 0.5);
  assert.equal(chronographPeekFromDrag({ startPeek: 0, deltaPx: 400 }), 1);
});

test("peek drag stays relative to the peek at pointer down", () => {
  assert.equal(chronographPeekFromDrag({ startPeek: 1, deltaPx: -90 }), 0.5);
  assert.equal(chronographPeekFromDrag({ startPeek: 1, deltaPx: 40 }), 1);
  assert.equal(chronographPeekFromDrag({ startPeek: 0.2, deltaPx: -80 }), 0);
});

test("present cycles drain fluid below Now and show remaining time", () => {
  const goals = new Map<string, GoalRecord>([
    [
      "carry",
      { id: "carry", title: "Carry", description: "", state: "needsAction" },
    ],
  ]);
  const layout = layoutChronograph({
    tracks,
    schedule: [{ goal: "carry", cycle: "week-now" }],
    goals,
    nowMs,
    timeZone: "UTC",
    peek: 0,
    mobile: false,
    pulled: false,
  });
  assert.equal(layout.tracks.length, 3);
  const first = layout.tracks[0];
  const last = layout.tracks[layout.tracks.length - 1];
  if (first === undefined || last === undefined) return;
  assert.equal(last.widthPx > first.widthPx, true);
  const day = last.cycles.find((cycle) => cycle.cycle === "day-now");
  if (day === undefined) return;
  assert.equal(day.phase, "present");
  assert.equal(day.remaining.length > 0, true);
  assert.equal(day.fluidHeightPx > 0, true);
  assert.equal(day.fluidTopPx >= 0, true);
});

test("mobile pulled Chronograph keeps every track inside the drawer", () => {
  const resting = layoutChronograph({
    tracks,
    schedule: [],
    goals: new Map(),
    nowMs,
    timeZone: "UTC",
    peek: 0,
    mobile: true,
    pulled: true,
  });
  const peeked = layoutChronograph({
    tracks,
    schedule: [],
    goals: new Map(),
    nowMs,
    timeZone: "UTC",
    peek: 1,
    mobile: true,
    pulled: true,
  });
  assert.equal(resting.tracks.length, 3);
  assert.equal(peeked.tracks.length, 3);
  let restingTotal = 0;
  let peekedTotal = 0;
  for (const track of resting.tracks) restingTotal += track.widthPx;
  for (const track of peeked.tracks) peekedTotal += track.widthPx;
  assert.equal(restingTotal <= CHRONOGRAPH_MOBILE_DRAWER_PX, true);
  assert.equal(peekedTotal <= CHRONOGRAPH_MOBILE_DRAWER_PX, true);
  const restFirst = resting.tracks[0];
  const restLast = resting.tracks[resting.tracks.length - 1];
  const peekFirst = peeked.tracks[0];
  const peekLast = peeked.tracks[peeked.tracks.length - 1];
  if (
    restFirst === undefined ||
    restLast === undefined ||
    peekFirst === undefined ||
    peekLast === undefined
  ) {
    return;
  }
  assert.equal(restLast.widthPx > restFirst.widthPx, true);
  assert.equal(
    peekFirst.widthPx - restFirst.widthPx > peekLast.widthPx - restLast.widthPx,
    true,
  );
});

test("mobile resting layout shows the last two tracks", () => {
  const layout = layoutChronograph({
    tracks,
    schedule: [],
    goals: new Map(),
    nowMs,
    timeZone: "UTC",
    peek: 0,
    mobile: true,
    pulled: false,
  });
  assert.deepEqual(
    layout.tracks.map((track) => track.track),
    ["week", "day"],
  );
});
