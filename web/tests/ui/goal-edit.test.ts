import assert from "node:assert/strict";
import { test } from "node:test";
import { resolveInstantMs } from "../../src/domain/datetime.ts";
import type { GoalRecord } from "../../src/domain/goals.ts";
import {
  addCivilDays,
  blockedByPickerExclude,
  blocksPickerExclude,
  cycleRangeLabel,
  dueHumanLabel,
  linkQueryFromNotes,
  matchingGoals,
  mondayFirstCalendar,
  parentPickerExclude,
  parseNaturalDue,
  wallDue,
} from "../../src/ui/goal-edit.ts";

test("due labels use weekday and the plan timezone", () => {
  const ms = resolveInstantMs({
    wall: { local: "2026-12-18T09:00:00", timeZone: "Europe/Berlin" },
  });
  assert.equal(ms === null, false);
  if (ms === null) return;
  const now = Date.parse("2026-12-18T10:00:00.000Z");
  assert.equal(dueHumanLabel(ms, "Europe/Berlin", now), "Fri 18 Dec");
});

test("due labels include the year when it differs from today", () => {
  const ms = resolveInstantMs({
    wall: { local: "2027-01-05T09:00:00", timeZone: "UTC" },
  });
  assert.equal(ms === null, false);
  if (ms === null) return;
  const now = Date.parse("2026-12-18T10:00:00.000Z");
  assert.equal(dueHumanLabel(ms, "UTC", now), "Tue 5 Jan 2027");
});

test("natural dates read today, tomorrow, next Monday, and a named day", () => {
  const now = Date.parse("2026-12-18T10:00:00.000Z");
  const time = { hour: 9, minute: 0 };
  assert.deepEqual(parseNaturalDue("today", now, "UTC", time), {
    kind: "when",
    year: 2026,
    month: 12,
    day: 18,
    hour: 9,
    minute: 0,
  });
  assert.deepEqual(parseNaturalDue("tomorrow 17:30", now, "UTC", time), {
    kind: "when",
    year: 2026,
    month: 12,
    day: 19,
    hour: 17,
    minute: 30,
  });
  assert.deepEqual(parseNaturalDue("next mon", now, "UTC", time), {
    kind: "when",
    year: 2026,
    month: 12,
    day: 21,
    hour: 9,
    minute: 0,
  });
  assert.deepEqual(parseNaturalDue("Fri 19 Dec", now, "UTC", time), {
    kind: "when",
    year: 2026,
    month: 12,
    day: 19,
    hour: 9,
    minute: 0,
  });
  assert.deepEqual(parseNaturalDue("clear", now, "UTC", time), {
    kind: "clear",
  });
});

test("yearless named dates roll forward past today and explicit years parse", () => {
  const now = Date.parse("2026-12-18T10:00:00.000Z");
  const time = { hour: 9, minute: 0 };
  assert.deepEqual(parseNaturalDue("5 Jan", now, "UTC", time), {
    kind: "when",
    year: 2027,
    month: 1,
    day: 5,
    hour: 9,
    minute: 0,
  });
  assert.deepEqual(parseNaturalDue("Jan 5", now, "UTC", time), {
    kind: "when",
    year: 2027,
    month: 1,
    day: 5,
    hour: 9,
    minute: 0,
  });
  assert.deepEqual(parseNaturalDue("19 Dec 2027", now, "UTC", time), {
    kind: "when",
    year: 2027,
    month: 12,
    day: 19,
    hour: 9,
    minute: 0,
  });
  assert.equal(parseNaturalDue("next tuesday 9am", now, "UTC", time), null);
});

test("yearless 29 Feb rolls forward to the next leap day", () => {
  const time = { hour: 9, minute: 0 };
  const inNonLeapDecember = Date.parse("2026-12-18T10:00:00.000Z");
  assert.deepEqual(parseNaturalDue("29 Feb", inNonLeapDecember, "UTC", time), {
    kind: "when",
    year: 2028,
    month: 2,
    day: 29,
    hour: 9,
    minute: 0,
  });
  const beforeLeapDay = Date.parse("2028-02-28T10:00:00.000Z");
  assert.deepEqual(parseNaturalDue("29 Feb", beforeLeapDay, "UTC", time), {
    kind: "when",
    year: 2028,
    month: 2,
    day: 29,
    hour: 9,
    minute: 0,
  });
  const afterLeapDay = Date.parse("2028-03-01T10:00:00.000Z");
  assert.deepEqual(parseNaturalDue("29 Feb", afterLeapDay, "UTC", time), {
    kind: "when",
    year: 2032,
    month: 2,
    day: 29,
    hour: 9,
    minute: 0,
  });
});

test("the calendar grid starts on Monday", () => {
  const cells = mondayFirstCalendar(2026, 12);
  const first = cells[0];
  assert.equal(first === undefined, false);
  if (first === undefined) return;
  assert.equal(first.day, 30);
  assert.equal(first.inMonth, false);
  const firstOfMonth = cells.find((cell) => cell.inMonth && cell.day === 1);
  assert.equal(firstOfMonth === undefined, false);
  assert.equal(cells.length % 7, 0);
});

test("notes ending in @ or / open a link query", () => {
  assert.deepEqual(linkQueryFromNotes("Draft @alp"), {
    trigger: "@",
    query: "alp",
  });
  assert.deepEqual(linkQueryFromNotes("/"), { trigger: "/", query: "" });
  assert.equal(linkQueryFromNotes("plain notes"), null);
});

test("wall due keeps the plan timezone", () => {
  assert.deepEqual(
    wallDue(
      { year: 2026, month: 12, day: 19 },
      { hour: 9, minute: 0 },
      "Europe/Berlin",
    ),
    {
      wall: { local: "2026-12-19T09:00:00", timeZone: "Europe/Berlin" },
    },
  );
  assert.deepEqual(addCivilDays({ year: 2026, month: 12, day: 31 }, 1), {
    year: 2027,
    month: 1,
    day: 1,
  });
});

test("parent picker hides the current parent and descendants", () => {
  const goals = goalMap([
    goal("alpha", "Alpha"),
    goal("launch", "Launch"),
    goal("notes", "Notes"),
    goal("invite", "Invite"),
  ]);
  const exclude = parentPickerExclude("launch", [
    { child: "launch", parent: "alpha" },
    { child: "notes", parent: "launch" },
  ]);
  assert.deepEqual(
    matchingGoals(goals, "", exclude).map((row) => row.id),
    ["invite"],
  );
});

test("dependency pickers hide existing edges and the implied parent block", () => {
  const goals = goalMap([
    goal("alpha", "Alpha"),
    goal("launch", "Launch"),
    goal("notes", "Notes"),
    goal("invite", "Invite"),
  ]);
  const blocks = [
    { blocker: "invite", blocked: "notes" },
    { blocker: "notes", blocked: "alpha" },
  ];
  const parents = [{ child: "notes", parent: "launch" }];
  assert.deepEqual(
    matchingGoals(goals, "", blockedByPickerExclude("notes", blocks)).map(
      (row) => row.id,
    ),
    ["launch"],
  );
  assert.deepEqual(
    matchingGoals(goals, "", blocksPickerExclude("notes", blocks, parents)).map(
      (row) => row.id,
    ),
    ["invite"],
  );
});

test("blocked-by picker hides goals already downstream of this goal", () => {
  const goals = goalMap([
    goal("alpha", "Alpha"),
    goal("launch", "Launch"),
    goal("notes", "Notes"),
    goal("invite", "Invite"),
  ]);
  const blocks = [
    { blocker: "notes", blocked: "alpha" },
    { blocker: "alpha", blocked: "launch" },
  ];
  assert.deepEqual(
    matchingGoals(goals, "", blockedByPickerExclude("notes", blocks)).map(
      (row) => row.id,
    ),
    ["invite"],
  );
});

test("cycle range labels use the interval dates", () => {
  const start = Date.parse("2026-12-15T00:00:00.000Z");
  const end = Date.parse("2026-12-22T00:00:00.000Z");
  assert.equal(cycleRangeLabel(start, end, "UTC"), "15 Dec – 22 Dec");
});

function goal(id: string, title: string): GoalRecord {
  return {
    id,
    title,
    description: "",
    state: "needsAction",
  };
}

function goalMap(rows: readonly GoalRecord[]): ReadonlyMap<string, GoalRecord> {
  return new Map(rows.map((row) => [row.id, row]));
}
