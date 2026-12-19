import assert from "node:assert/strict";
import { test } from "node:test";
import {
  calendarOverlayIsEmpty,
  EMPTY_CALENDAR_OVERLAY,
  fitGhostTitle,
  GHOST_CHIP_MAX_WIDTH,
  GHOST_CHIP_PAD_X,
  ghostChipWidth,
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

test("drag ghost sizes to the title and ellipsizes a long title", () => {
  const shortWidth = ghostChipWidth({
    titleWidth: 52,
    maxWidth: GHOST_CHIP_MAX_WIDTH,
  });
  assert.equal(shortWidth, 52 + GHOST_CHIP_PAD_X * 2);

  const longWidth = ghostChipWidth({
    titleWidth: 280,
    maxWidth: GHOST_CHIP_MAX_WIDTH,
  });
  assert.equal(longWidth, GHOST_CHIP_MAX_WIDTH);

  const fitted = fitGhostTitle({
    title: "Draft kitchen shelf dimensions",
    maxTextWidth: GHOST_CHIP_MAX_WIDTH - GHOST_CHIP_PAD_X * 2,
    measure: (text) => text.length * 7,
  });
  assert.equal(fitted.endsWith("…"), true);
  assert.equal(fitted.length < "Draft kitchen shelf dimensions".length, true);
  assert.equal(
    fitted.length * 7 <= GHOST_CHIP_MAX_WIDTH - GHOST_CHIP_PAD_X * 2,
    true,
  );
  assert.equal(
    fitGhostTitle({
      title: "Ship notes",
      maxTextWidth: GHOST_CHIP_MAX_WIDTH - GHOST_CHIP_PAD_X * 2,
      measure: (text) => text.length * 7,
    }),
    "Ship notes",
  );
});
