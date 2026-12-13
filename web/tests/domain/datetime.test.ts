import assert from "node:assert/strict";
import { test } from "node:test";
import {
  cycleContainsInstant,
  resolveInstantMs,
  sameLocalDay,
} from "../../src/domain/datetime.ts";

test("resolves a fixed instant", () => {
  const ms = resolveInstantMs({
    fixed: {
      instant: "2026-12-12T12:00:00.000Z",
      timeZone: "UTC",
    },
  });
  assert.equal(ms, Date.parse("2026-12-12T12:00:00.000Z"));
});

test("resolves a Berlin wall time outside DST edges", () => {
  const ms = resolveInstantMs({
    wall: { local: "2026-07-01T12:00:00", timeZone: "Europe/Berlin" },
  });
  assert.equal(ms, Date.parse("2026-07-01T10:00:00.000Z"));
});

test("resolves an ambiguous Berlin fall-back to the earlier occurrence", () => {
  const ms = resolveInstantMs({
    wall: { local: "2026-10-25T02:30:00", timeZone: "Europe/Berlin" },
  });
  assert.equal(ms, Date.parse("2026-10-25T00:30:00.000Z"));
});

test("cycle membership is half-open on resolved instants", () => {
  const interval = {
    startTime: {
      wall: { local: "2026-12-08T00:00:00", timeZone: "Europe/Berlin" },
    },
    endTime: {
      wall: { local: "2026-12-15T00:00:00", timeZone: "Europe/Berlin" },
    },
  };
  const start = resolveInstantMs(interval.startTime);
  const end = resolveInstantMs(interval.endTime);
  assert.notEqual(start, null);
  assert.notEqual(end, null);
  if (start === null || end === null) return;
  assert.equal(cycleContainsInstant(interval, start), true);
  assert.equal(cycleContainsInstant(interval, end - 1), true);
  assert.equal(cycleContainsInstant(interval, end), false);
});

test("sameLocalDay compares calendar days in a zone", () => {
  const morning = Date.parse("2026-12-12T08:00:00.000Z");
  const evening = Date.parse("2026-12-12T20:00:00.000Z");
  const nextDay = Date.parse("2026-12-13T01:00:00.000Z");
  assert.equal(sameLocalDay(morning, "UTC", evening), true);
  assert.equal(sameLocalDay(morning, "UTC", nextDay), false);
});
