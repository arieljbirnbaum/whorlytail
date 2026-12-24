import assert from "node:assert/strict";
import { test } from "node:test";
import { resolveInstantMs } from "../../src/domain/datetime.ts";
import {
  endpointDraftsFromInterval,
  formatCycleEndEndpoint,
  formatCycleEndpoint,
  intervalFromEndpointText,
  intervalFromInstants,
  intervalKeepingStoredEndpoints,
  parseCycleEndEndpoint,
  parseCycleEndpoint,
  wallInstantsForEndpoint,
} from "../../src/ui/cycle-endpoints.ts";

const zone = "Europe/Berlin";

test("endpoint labels use day month year and a middot clock", () => {
  const start = resolveInstantMs({
    wall: { local: "2026-12-15T09:00:00", timeZone: zone },
  });
  assert.notEqual(start, null);
  if (start === null) return;
  assert.equal(formatCycleEndpoint(start, zone), "15 Dec 2026 · 09:00");
});

test("a midnight exclusive end reads as the previous day at 23:59", () => {
  const end = resolveInstantMs({
    wall: { local: "2026-12-22T00:00:00", timeZone: zone },
  });
  assert.notEqual(end, null);
  if (end === null) return;
  assert.equal(formatCycleEndEndpoint(end, zone), "21 Dec 2026 · 23:59");
});

test("human endpoint text round-trips through the plan timezone", () => {
  const start = parseCycleEndpoint("15 Dec 2026 · 09:00", zone);
  const end = parseCycleEndEndpoint("21 Dec 2026 · 23:59", zone);
  assert.equal(
    start,
    resolveInstantMs({
      wall: { local: "2026-12-15T09:00:00", timeZone: zone },
    }),
  );
  assert.equal(
    end,
    resolveInstantMs({
      wall: { local: "2026-12-22T00:00:00", timeZone: zone },
    }),
  );
  const interval = intervalFromEndpointText({
    startText: "15 Dec 2026 · 09:00",
    endText: "21 Dec 2026 · 23:59",
    timeZone: zone,
  });
  assert.notEqual(interval, null);
});

test("invalid calendar dates such as 31 Feb 2026 are rejected", () => {
  assert.equal(parseCycleEndpoint("31 Feb 2026 · 09:00", zone), null);
  assert.equal(parseCycleEndpoint("29 Feb 2026 · 09:00", zone), null);
});

test("fall-back DST lists both matching instants in order", () => {
  const choices = wallInstantsForEndpoint("25 Oct 2026 · 02:30", zone);
  assert.equal(choices.length, 2);
  const first = choices[0];
  const second = choices[1];
  assert.notEqual(first, undefined);
  assert.notEqual(second, undefined);
  if (first === undefined || second === undefined) return;
  assert.equal(first.instantMs < second.instantMs, true);
  assert.match(first.label, /1st$/);
  assert.match(second.label, /2nd$/);
  assert.equal(second.instantMs - first.instantMs, 3_600_000);
  const earlier = intervalFromInstants({
    startMs: first.instantMs,
    endMs: first.instantMs + 3_600_000,
    timeZone: zone,
  });
  const later = intervalFromInstants({
    startMs: second.instantMs,
    endMs: second.instantMs + 3_600_000,
    timeZone: zone,
  });
  assert.notEqual(earlier, null);
  assert.notEqual(later, null);
  if (earlier === null || later === null) return;
  const earlierStart = resolveInstantMs(earlier.startTime);
  const laterStart = resolveInstantMs(later.startTime);
  assert.equal(earlierStart, first.instantMs);
  assert.equal(laterStart, second.instantMs);
  assert.notEqual(earlierStart, null);
  assert.notEqual(laterStart, null);
  if (earlierStart === null || laterStart === null) return;
  assert.equal(laterStart - earlierStart, 3_600_000);
  assert.equal("fixed" in earlier.startTime, true);
  assert.equal("fixed" in later.startTime, true);
  const kept = intervalKeepingStoredEndpoints({
    startText: "25 Oct 2026 · 02:30",
    endText: "27 Oct 2026 · 09:00",
    timeZone: zone,
    current: later,
  });
  assert.notEqual(kept, null);
  if (kept === null) return;
  assert.equal(resolveInstantMs(kept.startTime), second.instantMs);
  const drafts = endpointDraftsFromInterval(later, zone);
  assert.notEqual(drafts, null);
  if (drafts === null) return;
  const unchanged = intervalKeepingStoredEndpoints({
    startText: drafts.start,
    endText: drafts.end,
    timeZone: zone,
    current: later,
  });
  assert.notEqual(unchanged, null);
  if (unchanged === null) return;
  assert.equal(resolveInstantMs(unchanged.startTime), second.instantMs);
  assert.equal(
    resolveInstantMs(unchanged.endTime),
    second.instantMs + 3_600_000,
  );
});
