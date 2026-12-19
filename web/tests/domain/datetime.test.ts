import assert from "node:assert/strict";
import { test } from "node:test";
import {
  addLocalDaysMs,
  cycleContainsInstant,
  floorLocalHoursMs,
  localPartsInZone,
  resolveInstantMs,
  sameLocalDay,
  startOfLocalDayMs,
  startOfLocalIsoWeekMs,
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

test("local day and ISO week starts follow the plan timezone", () => {
  const eveningNy = Date.parse("2026-12-16T02:00:00.000Z");
  const dayStart = startOfLocalDayMs(eveningNy, "America/New_York");
  const weekStart = startOfLocalIsoWeekMs(eveningNy, "America/New_York");
  assert.equal(dayStart, Date.parse("2026-12-15T05:00:00.000Z"));
  assert.equal(weekStart, Date.parse("2026-12-14T05:00:00.000Z"));
  if (dayStart === null) assert.fail("expected New York midnight");
  const nextDay = addLocalDaysMs({
    instantMs: dayStart,
    days: 1,
    timeZone: "America/New_York",
  });
  assert.equal(nextDay, Date.parse("2026-12-16T05:00:00.000Z"));
  const floored = floorLocalHoursMs({
    instantMs: Date.parse("2026-12-15T20:30:00.000Z"),
    stepHours: 6,
    timeZone: "America/New_York",
  });
  assert.equal(floored, Date.parse("2026-12-15T17:00:00.000Z"));
  const berlinMidnight = startOfLocalDayMs(
    Date.parse("2026-12-14T23:30:00.000Z"),
    "Europe/Berlin",
  );
  assert.equal(berlinMidnight, Date.parse("2026-12-14T23:00:00.000Z"));
  if (berlinMidnight === null) return;
  const parts = localPartsInZone(berlinMidnight, "Europe/Berlin");
  if (parts === null) assert.fail("expected Berlin parts");
  assert.equal(parts.hour, 0);
});
