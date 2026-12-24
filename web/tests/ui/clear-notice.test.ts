import assert from "node:assert/strict";
import { test } from "node:test";
import { createUiModel } from "../../src/ui/model.ts";

test("clearNotice resets text, tone, and undo", () => {
  const model = createUiModel();
  model.flashUndoHint("Removed");
  assert.equal(model.noticeText.value, "Removed");
  assert.equal(model.noticeTone.value, "info");
  assert.equal(model.noticeUndo.value, true);
  model.clearNotice();
  assert.equal(model.noticeText.value, "");
  assert.equal(model.noticeTone.value, "clear");
  assert.equal(model.noticeUndo.value, false);
});
