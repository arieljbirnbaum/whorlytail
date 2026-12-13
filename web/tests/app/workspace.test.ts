import assert from "node:assert/strict";
import { test } from "node:test";
import { defaultCycleInterval } from "../../src/app/default-cycle.ts";

test("defaultCycleInterval spans a week around now in the plan zone", () => {
  const now = Date.parse("2026-12-13T12:00:00.000Z");
  const interval = defaultCycleInterval("Europe/Berlin", now);
  assert.deepEqual(interval, {
    startTime: {
      fixed: {
        instant: "2026-12-10T12:00:00.000Z",
        timeZone: "Europe/Berlin",
      },
    },
    endTime: {
      fixed: {
        instant: "2026-12-17T12:00:00.000Z",
        timeZone: "Europe/Berlin",
      },
    },
  });
});
