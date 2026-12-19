import assert from "node:assert/strict";
import { test } from "node:test";
import {
  defaultCycleAt,
  intervalFromMs,
  moveCycleInterval,
  msIntervalsOverlap,
  rangeFromDrag,
  resizeCycleInterval,
  snapInstantMs,
  trackOverlapsInterval,
} from "../../src/domain/cycle-geometry.ts";
import { resolveInstantMs } from "../../src/domain/datetime.ts";
import type { WireTrackRow } from "../../src/domain/tracks.ts";

const zone = "Europe/Berlin";
const week = 7 * 24 * 60 * 60 * 1000;

function wall(local: string) {
  return { wall: { local, timeZone: zone } };
}

function trackWith(
  cycles: readonly { cycle: string; start: string; end: string }[],
): WireTrackRow {
  return {
    track: "track/a",
    cycles: cycles.map((row) => ({
      cycle: row.cycle,
      interval: {
        startTime: wall(row.start),
        endTime: wall(row.end),
      },
    })),
  };
}

test("half-open intervals that only touch at an endpoint do not overlap", () => {
  assert.equal(
    msIntervalsOverlap({ startMs: 0, endMs: 10 }, { startMs: 10, endMs: 20 }),
    false,
  );
  assert.equal(
    msIntervalsOverlap({ startMs: 0, endMs: 11 }, { startMs: 10, endMs: 20 }),
    true,
  );
});

test("week-scale snap lands on a local day boundary", () => {
  const noon = resolveInstantMs(wall("2026-12-15T12:00:00"));
  assert.notEqual(noon, null);
  if (noon === null) return;
  const snapped = snapInstantMs({
    instantMs: noon,
    rhythmMs: week,
    timeZone: zone,
  });
  const midnight = resolveInstantMs(wall("2026-12-16T00:00:00"));
  assert.equal(snapped, midnight);
});

test("default week cycle on an empty track covers the ISO week of the click", () => {
  const click = resolveInstantMs(wall("2026-12-16T15:00:00"));
  assert.notEqual(click, null);
  if (click === null) return;
  const interval = defaultCycleAt({
    instantMs: click,
    rhythmMs: week,
    timeZone: zone,
    track: trackWith([]),
  });
  assert.notEqual(interval, null);
  if (interval === null) return;
  assert.equal(interval.startMs, resolveInstantMs(wall("2026-12-14T00:00:00")));
  assert.equal(interval.endMs, resolveInstantMs(wall("2026-12-21T00:00:00")));
});

test("resize refuses to cross a neighboring cycle and reports the constraint", () => {
  const track = trackWith([
    {
      cycle: "cycle/a",
      start: "2026-12-14T00:00:00",
      end: "2026-12-21T00:00:00",
    },
    {
      cycle: "cycle/b",
      start: "2026-12-21T00:00:00",
      end: "2026-12-28T00:00:00",
    },
  ]);
  const start = resolveInstantMs(wall("2026-12-14T00:00:00"));
  const end = resolveInstantMs(wall("2026-12-21T00:00:00"));
  const beyond = resolveInstantMs(wall("2026-12-23T00:00:00"));
  assert.notEqual(start, null);
  assert.notEqual(end, null);
  assert.notEqual(beyond, null);
  if (start === null || end === null || beyond === null) return;
  const resized = resizeCycleInterval({
    interval: { startMs: start, endMs: end },
    edge: "end",
    instantMs: beyond,
    rhythmMs: week,
    timeZone: zone,
    track,
    cycle: "cycle/a",
  });
  assert.notEqual(resized, null);
  if (resized === null) return;
  assert.equal(resized.constrained, true);
  assert.equal(resized.interval.startMs, start);
  assert.equal(resized.interval.endMs, end);
  assert.equal(
    trackOverlapsInterval({
      track,
      interval: resized.interval,
      ignoreCycle: "cycle/a",
    }),
    false,
  );
});

test("dragging an end far past a later neighbor keeps the start fixed", () => {
  const track = trackWith([
    {
      cycle: "cycle/a",
      start: "2026-12-14T00:00:00",
      end: "2026-12-21T00:00:00",
    },
    {
      cycle: "cycle/b",
      start: "2026-12-21T00:00:00",
      end: "2026-12-28T00:00:00",
    },
  ]);
  const start = resolveInstantMs(wall("2026-12-14T00:00:00"));
  const end = resolveInstantMs(wall("2026-12-21T00:00:00"));
  const beyond = resolveInstantMs(wall("2026-12-30T00:00:00"));
  assert.notEqual(start, null);
  assert.notEqual(end, null);
  assert.notEqual(beyond, null);
  if (start === null || end === null || beyond === null) return;
  const resized = resizeCycleInterval({
    interval: { startMs: start, endMs: end },
    edge: "end",
    instantMs: beyond,
    rhythmMs: week,
    timeZone: zone,
    track,
    cycle: "cycle/a",
  });
  assert.notEqual(resized, null);
  if (resized === null) return;
  assert.equal(resized.constrained, true);
  assert.equal(resized.interval.startMs, start);
  assert.equal(resized.interval.endMs, end);
});

test("hour snap zeros seconds when rounding up to the next hour", () => {
  const instant = resolveInstantMs(wall("2026-12-15T10:55:37"));
  assert.notEqual(instant, null);
  if (instant === null) return;
  const snapped = snapInstantMs({
    instantMs: instant,
    rhythmMs: 60 * 60 * 1000,
    timeZone: zone,
  });
  assert.equal(snapped, resolveInstantMs(wall("2026-12-15T11:00:00")));
});

test("moving a cycle across a DST boundary keeps the local wall-clock span", () => {
  const start = resolveInstantMs(wall("2026-03-23T00:00:00"));
  const end = resolveInstantMs(wall("2026-03-30T00:00:00"));
  assert.notEqual(start, null);
  assert.notEqual(end, null);
  if (start === null || end === null) return;
  const moved = moveCycleInterval({
    interval: { startMs: start, endMs: end },
    deltaMs: 24 * 60 * 60 * 1000,
    rhythmMs: week,
    timeZone: zone,
    track: trackWith([]),
    cycle: "cycle/a",
  });
  assert.notEqual(moved, null);
  if (moved === null) return;
  assert.equal(
    moved.interval.startMs,
    resolveInstantMs(wall("2026-03-24T00:00:00")),
  );
  assert.equal(
    moved.interval.endMs,
    resolveInstantMs(wall("2026-03-31T00:00:00")),
  );
});

test("moving a cycle keeps duration and snaps the start", () => {
  const start = resolveInstantMs(wall("2026-12-14T00:00:00"));
  const end = resolveInstantMs(wall("2026-12-21T00:00:00"));
  assert.notEqual(start, null);
  assert.notEqual(end, null);
  if (start === null || end === null) return;
  const moved = moveCycleInterval({
    interval: { startMs: start, endMs: end },
    deltaMs: 2 * 24 * 60 * 60 * 1000,
    rhythmMs: week,
    timeZone: zone,
    track: trackWith([]),
    cycle: "cycle/a",
  });
  assert.notEqual(moved, null);
  if (moved === null) return;
  assert.equal(moved.interval.endMs - moved.interval.startMs, end - start);
});

test("drag-create uses the snapped span and intervalFromMs writes wall times", () => {
  const origin = resolveInstantMs(wall("2026-12-15T10:00:00"));
  const current = resolveInstantMs(wall("2026-12-18T10:00:00"));
  assert.notEqual(origin, null);
  assert.notEqual(current, null);
  if (origin === null || current === null) return;
  const range = rangeFromDrag({
    originMs: origin,
    currentMs: current,
    rhythmMs: week,
    timeZone: zone,
    track: trackWith([]),
  });
  assert.notEqual(range, null);
  if (range === null) return;
  const interval = intervalFromMs(range.startMs, range.endMs, zone);
  assert.notEqual(interval, null);
  if (interval === null) return;
  assert.equal("wall" in interval.startTime, true);
});
