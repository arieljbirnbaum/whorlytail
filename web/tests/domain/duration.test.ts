import { Temporal } from "temporal-polyfill";
import { describe, expect, it } from "vitest";
import {
  anchorAfterEdit,
  applyDuration,
  durationChips,
  readDuration,
  shiftByDuration,
} from "../../src/domain/duration.ts";
import { instantMs } from "../../src/domain/time.ts";
import { dateTimeOf, HOUR_MS } from "../../src/domain/wallClock.ts";
import { SEED_TIME_ZONE } from "../../src/preview/seed.ts";

function clock(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
) {
  return dateTimeOf(
    Temporal.PlainDateTime.from({ year, month, day, hour, minute }),
    SEED_TIME_ZONE,
    null,
  );
}

function wall(value: ReturnType<typeof clock> | null): string {
  if (value === null) {
    throw new Error("duration shift refused");
  }
  return Temporal.Instant.fromEpochMilliseconds(instantMs(value))
    .toZonedDateTimeISO(SEED_TIME_ZONE)
    .toPlainDateTime()
    .toString({ smallestUnit: "minute" });
}

function applied(
  interval: ReturnType<typeof applyDuration>,
): NonNullable<ReturnType<typeof applyDuration>> {
  if (interval === null) {
    throw new Error("duration apply refused");
  }
  return interval;
}

describe("duration anchor", () => {
  it("starts on the start edge and follows the last edited endpoint", () => {
    expect(anchorAfterEdit("start", "duration")).toBe("start");
    expect(anchorAfterEdit("start", "end")).toBe("end");
    expect(anchorAfterEdit("end", "duration")).toBe("end");
    expect(anchorAfterEdit("end", "start")).toBe("start");
  });
});

describe("duration arithmetic", () => {
  it("keeps the wall clock across a spring-forward day", () => {
    const start = clock(2026, 3, 28, 9, 0);
    const end = shiftByDuration(start, { count: 1, unit: "day" }, "forward");
    expect(wall(end)).toBe("2026-03-29T09:00");
    if (end === null) {
      throw new Error("duration shift refused");
    }
    expect(instantMs(end) - instantMs(start)).toBe(23 * HOUR_MS);
  });

  it("keeps the wall clock across a fall-back day", () => {
    const start = clock(2026, 10, 24, 9, 0);
    const end = shiftByDuration(start, { count: 1, unit: "day" }, "forward");
    expect(wall(end)).toBe("2026-10-25T09:00");
    if (end === null) {
      throw new Error("duration shift refused");
    }
    expect(instantMs(end) - instantMs(start)).toBe(25 * HOUR_MS);
    expect(
      readDuration({
        startTime: start,
        endTime: end,
      }),
    ).toEqual({ kind: "exact", amount: { count: 1, unit: "day" } });
  });

  it("adds an exact hour across the skipped spring-forward hour", () => {
    const start = clock(2026, 3, 29, 1, 30);
    const end = shiftByDuration(start, { count: 1, unit: "hour" }, "forward");
    expect(wall(end)).toBe("2026-03-29T03:30");
    if (end === null) {
      throw new Error("duration shift refused");
    }
    expect(instantMs(end) - instantMs(start)).toBe(HOUR_MS);
  });

  it("adds exact minutes and calendar weeks and months", () => {
    const start = clock(2026, 3, 25, 9, 0);
    expect(
      wall(shiftByDuration(start, { count: 15, unit: "minute" }, "forward")),
    ).toBe("2026-03-25T09:15");
    const week = shiftByDuration(start, { count: 1, unit: "week" }, "forward");
    expect(wall(week)).toBe("2026-04-01T09:00");
    if (week === null) {
      throw new Error("duration shift refused");
    }
    expect(instantMs(week) - instantMs(start)).toBe(167 * HOUR_MS);
    expect(
      wall(
        shiftByDuration(
          clock(2026, 1, 31, 8, 0),
          { count: 1, unit: "month" },
          "forward",
        ),
      ),
    ).toBe("2026-02-28T08:00");
  });

  it("moves the free endpoint from the chosen anchor", () => {
    const interval = {
      startTime: clock(2026, 12, 29, 9, 0),
      endTime: clock(2026, 12, 30, 9, 0),
    };
    const fromStart = applied(
      applyDuration(interval, { count: 2, unit: "day" }, "start"),
    );
    expect(fromStart.startTime).toBe(interval.startTime);
    expect(wall(fromStart.endTime)).toBe("2026-12-31T09:00");
    const untilEnd = applied(
      applyDuration(interval, { count: 2, unit: "day" }, "end"),
    );
    expect(untilEnd.endTime).toBe(interval.endTime);
    expect(wall(untilEnd.startTime)).toBe("2026-12-28T09:00");
  });

  it("reads an exact unit without rewriting a mixed duration", () => {
    expect(
      readDuration({
        startTime: clock(2026, 12, 29, 9, 0),
        endTime: clock(2027, 1, 5, 9, 0),
      }),
    ).toEqual({ kind: "exact", amount: { count: 1, unit: "week" } });
    expect(
      readDuration({
        startTime: clock(2026, 12, 29, 9, 0),
        endTime: clock(2026, 12, 30, 11, 0),
      }),
    ).toEqual({ kind: "exact", amount: { count: 26, unit: "hour" } });
    const mixed = {
      startTime: clock(2026, 3, 28, 9, 0),
      endTime: clock(2026, 3, 29, 10, 0),
    };
    const reading = readDuration(mixed);
    expect(reading.kind).toBe("exact");
    expect(reading.amount).toEqual({ count: 24, unit: "hour" });
    expect(applyDuration(mixed, reading.amount, "start")).toEqual(mixed);
  });

  it("refuses a calendar shift that leaves the representable range", () => {
    const start = clock(2026, 12, 29, 9, 0);
    expect(
      shiftByDuration(start, { count: 10_000_000, unit: "month" }, "forward"),
    ).toBeNull();
  });

  it("offers fine chips on the day scale", () => {
    expect(durationChips("day").map(({ label }) => label)).toEqual([
      "15m",
      "30m",
      "1h",
      "1 day",
    ]);
    expect(durationChips("week").some(({ label }) => label === "15m")).toBe(
      false,
    );
  });
});
