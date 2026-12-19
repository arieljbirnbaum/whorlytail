import assert from "node:assert/strict";
import { test } from "node:test";
import {
  calendarOverlayIsEmpty,
  EMPTY_CALENDAR_OVERLAY,
} from "../../src/scene/board-overlay.ts";

test("calendar overlay is empty only when no drag cue is set", () => {
  assert.equal(calendarOverlayIsEmpty(EMPTY_CALENDAR_OVERLAY), true);
  assert.equal(
    calendarOverlayIsEmpty({
      ...EMPTY_CALENDAR_OVERLAY,
      highlightCycle: "cycle/a",
    }),
    false,
  );
  assert.equal(
    calendarOverlayIsEmpty({
      ...EMPTY_CALENDAR_OVERLAY,
      ghost: { title: "Ship notes", x: 12, y: 40 },
    }),
    false,
  );
});
