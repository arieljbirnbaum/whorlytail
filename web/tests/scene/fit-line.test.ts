import assert from "node:assert/strict";
import { test } from "node:test";
import { fitLine, truncate } from "../../src/scene/board-paint-helpers.ts";

test("truncate prefers a word boundary over a mid-word cut", () => {
  assert.equal(
    truncate("Draft alpha release notes", 40),
    "Draft alpha release notes",
  );
  assert.equal(truncate("Draft alpha release notes", 18), "Draft alpha…");
  assert.equal(truncate("Implement", 20), "Implement");
});

test("fitLine keeps a readable cycle span when the focused track is wide", () => {
  const span = "15 Dec – 21 Dec";
  assert.equal(fitLine(span, 180), span);
});
