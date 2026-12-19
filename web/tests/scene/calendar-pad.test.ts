import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CALENDAR_PAD_X,
  CALENDAR_PAD_X_NARROW,
  calendarPadLeft,
} from "../../src/scene/board-paint-helpers.ts";

test("narrow viewports use a slimmer Now gutter", () => {
  assert.equal(calendarPadLeft(390), CALENDAR_PAD_X_NARROW);
  assert.equal(calendarPadLeft(640), CALENDAR_PAD_X_NARROW);
  assert.equal(calendarPadLeft(641), CALENDAR_PAD_X);
  assert.ok(CALENDAR_PAD_X_NARROW < CALENDAR_PAD_X);
  assert.ok(CALENDAR_PAD_X_NARROW / 390 < 0.2);
});
