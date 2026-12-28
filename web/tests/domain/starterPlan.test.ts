import { expect, test } from "vitest";
import { applyBacklogCommand } from "../../src/domain/applyBacklogCommand.ts";
import { EMPTY_PLAN_TABLES } from "../../src/domain/planTables.ts";
import { planUri, starterTracks } from "../../src/domain/starterPlan.ts";

function starterIntervals(timeZone: string, nowMs: number) {
  let ids = 0;
  const command = starterTracks("plan", timeZone, nowMs, () => {
    ids += 1;
    return `${ids}`;
  });
  const result = applyBacklogCommand(EMPTY_PLAN_TABLES, command);
  if (result.kind === "rejected") {
    throw new Error(JSON.stringify(result.rejection));
  }
  const { trackOrder, cycles } = result.tables;
  const day = (wall: unknown): string =>
    /(\d{4}-\d\d-\d\d)T00:00:00/.exec(JSON.stringify(wall))?.[1] ?? "";
  return trackOrder.map((track) =>
    Object.values(cycles)
      .filter((cycle) => cycle.track === track)
      .map(({ interval }) => [day(interval.startTime), day(interval.endTime)]),
  );
}

test.each([
  [
    "a year's last week",
    "Europe/Berlin",
    Date.UTC(2026, 11, 28, 12),
    [
      ["2026-01-01", "2027-01-01"],
      ["2026-12-01", "2027-01-01"],
      ["2026-12-28", "2027-01-04"],
      ["2026-12-28", "2026-12-29"],
    ],
  ],
  [
    "a Sunday, in a leap February",
    "UTC",
    Date.UTC(2032, 1, 29, 12),
    [
      ["2032-01-01", "2033-01-01"],
      ["2032-02-01", "2032-03-01"],
      ["2032-02-23", "2032-03-01"],
      ["2032-02-29", "2032-03-01"],
    ],
  ],
  [
    "the owner's date, not the UTC one",
    "Pacific/Auckland",
    Date.UTC(2026, 11, 31, 12),
    [
      ["2027-01-01", "2028-01-01"],
      ["2027-01-01", "2027-02-01"],
      ["2026-12-28", "2027-01-04"],
      ["2027-01-01", "2027-01-02"],
    ],
  ],
])("the starter cycles hold %s", (_name, timeZone, nowMs, intervals) => {
  expect(starterIntervals(timeZone, nowMs)).toEqual(
    intervals.map((interval) => [interval]),
  );
});

test("plan addresses encode the username", () => {
  expect(planUri("ada.l-1_x", "whorlytail.test", "1")).toBe(
    "whorlytail://ada.l-1_x@whorlytail.test/plan/1",
  );
  expect(planUri("Zoë @/%!'()*~", "whorlytail.test", "1")).toBe(
    "whorlytail://Zo%C3%AB%20%40%2F%25%21%27%28%29%2A~@whorlytail.test/plan/1",
  );
});
