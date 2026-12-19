import assert from "node:assert/strict";
import { test } from "node:test";
import {
  boardHasNoCycles,
  emptyTracksBesidePopulated,
} from "../../src/domain/board-empty.ts";

test("a plan with no tracks is fully empty", () => {
  assert.equal(boardHasNoCycles([]), true);
  assert.equal(emptyTracksBesidePopulated([]), false);
});

test("tracks that all lack cycles count as fully empty", () => {
  const tracks = [{ cycles: [] }, { cycles: [] }];
  assert.equal(boardHasNoCycles(tracks), true);
  assert.equal(emptyTracksBesidePopulated(tracks), false);
});

test("one empty track beside a populated track is not a full-board empty", () => {
  const tracks = [{ cycles: [{ cycle: "week" }] }, { cycles: [] }];
  assert.equal(boardHasNoCycles(tracks), false);
  assert.equal(emptyTracksBesidePopulated(tracks), true);
});
