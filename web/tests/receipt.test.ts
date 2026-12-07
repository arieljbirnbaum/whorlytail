import assert from "node:assert/strict";
import { test } from "node:test";
import { receipt } from "../src/receipt.ts";

test("receipt distinguishes a stored repeat, the next version, and a gap", () => {
  assert.equal(receipt(3, 2), "past");
  assert.equal(receipt(3, 3), "take");
  assert.equal(receipt(3, 4), "take");
  assert.equal(receipt(3, 6), "gap");
});
