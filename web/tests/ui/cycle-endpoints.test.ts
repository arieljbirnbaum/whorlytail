import assert from "node:assert/strict";
import { test } from "node:test";
import { resolveInstantMs } from "../../src/domain/datetime.ts";
import {
  formatCycleEndEndpoint,
  formatCycleEndpoint,
  intervalFromEndpointText,
  parseCycleEndEndpoint,
  parseCycleEndpoint,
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
