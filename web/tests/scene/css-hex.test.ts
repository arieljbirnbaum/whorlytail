import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { Window } from "happy-dom";
import { cssHex } from "../../src/scene/board-paint-helpers.ts";

let happy: Window | null = null;

beforeEach(() => {
  happy = new Window({ url: "https://whorlytail.test/" });
  Object.assign(globalThis, {
    window: happy,
    document: happy.document,
    getComputedStyle: happy.getComputedStyle.bind(happy),
  });
});

afterEach(() => {
  happy = null;
});

function requireDocument(): Document {
  const doc = globalThis.document;
  if (doc === undefined) throw new Error("document missing");
  return doc;
}

test("cssHex reads a six-digit custom property", () => {
  const doc = requireDocument();
  doc.documentElement.style.setProperty("--wt-surface", "#f7f4ec");
  assert.equal(cssHex("--wt-surface"), 0xf7f4ec);
});

test("cssHex expands a three-digit custom property", () => {
  const doc = requireDocument();
  doc.documentElement.style.setProperty("--wt-surface", "#fff");
  assert.equal(cssHex("--wt-surface"), 0xffffff);
});
