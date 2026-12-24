import assert from "node:assert/strict";
import { test } from "node:test";
import type { GoalRecord } from "../../src/domain/goals.ts";
import { goalGlyphState, nextGlyphDomainState } from "../../src/ui/glyph.ts";

const nowMs = Date.parse("2026-12-16T12:00:00.000Z");

function goal(state: GoalRecord["state"]): GoalRecord {
  return { id: "g/1", title: "Goal", description: "", state };
}

test("overdue unfinished goals render the unfinished glyph", () => {
  assert.equal(
    goalGlyphState({
      record: goal("needsAction"),
      dues: [
        {
          goal: "g/1",
          due: {
            fixed: { instant: "2026-12-10T00:00:00.000Z", timeZone: "UTC" },
          },
        },
      ],
      nowMs,
    }),
    "unfinished",
  );
});

test("glyph cycle walks todo active done then back to todo", () => {
  assert.equal(nextGlyphDomainState("needsAction"), "inProgress");
  assert.equal(nextGlyphDomainState("inProgress"), "completed");
  assert.equal(nextGlyphDomainState("completed"), "needsAction");
  assert.equal(nextGlyphDomainState("cancelled"), "needsAction");
});
