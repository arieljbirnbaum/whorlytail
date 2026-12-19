import assert from "node:assert/strict";
import { test } from "node:test";
import { resolveInstantMs } from "../../src/domain/datetime.ts";
import {
  addCivilDays,
  downstreamBlocks,
  dueHumanLabel,
  linkQueryFromNotes,
  mondayFirstCalendar,
  parentChain,
  parseNaturalDue,
  wallDue,
} from "../../src/ui/goal-edit.ts";

test("parent chain walks containment from the root down", () => {
  const chain = parentChain("notes", [
    { child: "notes", parent: "launch" },
    { child: "launch", parent: "alpha" },
  ]);
  assert.deepEqual(chain, ["alpha", "launch"]);
});

test("a parent shows as a via-parent block and is not listed twice", () => {
  const rows = downstreamBlocks(
    "notes",
    [
      { blocker: "notes", blocked: "launch" },
      { blocker: "notes", blocked: "invite" },
    ],
    [{ child: "notes", parent: "launch" }],
  );
  assert.deepEqual(rows, [
    { goal: "launch", viaParent: true },
    { goal: "invite", viaParent: false },
  ]);
});

test("due labels use weekday and the plan timezone", () => {
  const ms = resolveInstantMs({
    wall: { local: "2026-12-18T09:00:00", timeZone: "Europe/Berlin" },
  });
  assert.equal(ms === null, false);
  if (ms === null) return;
  assert.equal(dueHumanLabel(ms, "Europe/Berlin"), "Fri 18 Dec");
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
