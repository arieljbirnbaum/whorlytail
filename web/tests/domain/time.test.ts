import { describe, expect, test, vi } from "vitest";
import { instantMs } from "../../src/domain/time.ts";
import { DateTime } from "../../src/protocol/schema.generated.ts";
import { wireFixtures } from "../protocol/fixtures.ts";

function wall(local: string, timeZone: string): string {
  return new Date(instantMs({ wall: { local, timeZone } })).toISOString();
}

describe("wall times", () => {
  test.each([
    ["2026-01-15T09:00:00", "Europe/Berlin", "2026-01-15T08:00:00.000Z"],
    ["2026-07-15T09:00:00", "Europe/Berlin", "2026-07-15T07:00:00.000Z"],
    ["2026-07-15T09:00:00", "America/New_York", "2026-07-15T13:00:00.000Z"],
    ["2026-07-15T09:00:00", "Asia/Kathmandu", "2026-07-15T03:15:00.000Z"],
    ["2026-07-15T09:00:00", "Pacific/Kiritimati", "2026-07-14T19:00:00.000Z"],
    ["2026-07-15T09:00:00.250", "UTC", "2026-07-15T09:00:00.250Z"],
    ["2026-12-31T24:00:00", "Europe/Berlin", "2026-12-31T23:00:00.000Z"],
  ])("%s in %s", (local, timeZone, expected) => {
    expect(wall(local, timeZone)).toBe(expected);
  });

  test("a skipped time takes the offset from before the transition", () => {
    expect(wall("2026-03-29T02:30:00", "Europe/Berlin")).toBe(
      "2026-03-29T01:30:00.000Z",
    );
    expect(wall("2026-03-08T02:30:00", "America/New_York")).toBe(
      "2026-03-08T07:30:00.000Z",
    );
  });

  test("a repeated time is its first occurrence", () => {
    expect(wall("2026-10-25T02:30:00", "Europe/Berlin")).toBe(
      "2026-10-25T00:30:00.000Z",
    );
    expect(wall("2026-11-01T01:30:00", "America/New_York")).toBe(
      "2026-11-01T05:30:00.000Z",
    );
  });

  test("times around a transition keep their own offset", () => {
    expect(wall("2026-03-29T01:59:59", "Europe/Berlin")).toBe(
      "2026-03-29T00:59:59.000Z",
    );
    expect(wall("2026-03-29T03:00:00", "Europe/Berlin")).toBe(
      "2026-03-29T01:00:00.000Z",
    );
    expect(wall("2026-10-25T03:00:00", "Europe/Berlin")).toBe(
      "2026-10-25T02:00:00.000Z",
    );
  });

  test("a zone this browser does not know falls back to UTC, with one warning", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    for (const hour of ["09", "10"]) {
      expect(wall(`2026-07-15T${hour}:00:00`, "Mars/Olympus")).toBe(
        `2026-07-15T${hour}:00:00.000Z`,
      );
    }
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });
});

test("a fixed time is its instant, whatever its zone", () => {
  expect(
    instantMs({
      fixed: { instant: "2026-07-15T07:00:00Z", timeZone: "Europe/Berlin" },
    }),
  ).toBe(Date.parse("2026-07-15T07:00:00Z"));
});

test("every date the server can write has a place in time", () => {
  const dates = new Map(wireFixtures("responses")).get("DateTime") ?? [];
  expect(dates.length).toBeGreaterThan(0);
  for (const date of dates) {
    expect(instantMs(DateTime.parse(date))).not.toBeNaN();
  }
});
