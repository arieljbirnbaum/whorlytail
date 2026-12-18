import assert from "node:assert/strict";
import { test } from "node:test";
import { UndoStack } from "../../src/domain/undo.ts";

test("undo and redo reverse a single entry", () => {
  const stack = new UndoStack();
  const log: string[] = [];
  stack.push({
    label: "A",
    undo: () => {
      log.push("undo-A");
    },
    redo: () => {
      log.push("redo-A");
    },
  });
  assert.equal(stack.canUndo(), true);
  assert.equal(stack.canRedo(), false);
  assert.equal(stack.undo(), true);
  assert.deepEqual(log, ["undo-A"]);
  assert.equal(stack.canUndo(), false);
  assert.equal(stack.canRedo(), true);
  assert.equal(stack.redo(), true);
  assert.deepEqual(log, ["undo-A", "redo-A"]);
});

test("new push clears redo", () => {
  const stack = new UndoStack();
  const log: string[] = [];
  stack.push({
    label: "A",
    undo: () => {
      log.push("uA");
    },
    redo: () => {
      log.push("rA");
    },
  });
  stack.undo();
  stack.push({
    label: "B",
    undo: () => {
      log.push("uB");
    },
    redo: () => {
      log.push("rB");
    },
  });
  assert.equal(stack.canRedo(), false);
  stack.undo();
  assert.deepEqual(log, ["uA", "uB"]);
});

test("coalesced pushes keep the first undo and latest redo", async () => {
  const stack = new UndoStack();
  const log: string[] = [];
  stack.pushCoalesced({
    key: "edit",
    windowMs: 50,
    entry: {
      label: "edit",
      undo: () => {
        log.push("undo-first");
      },
      redo: () => {
        log.push("redo-first");
      },
    },
  });
  stack.pushCoalesced({
    key: "edit",
    windowMs: 50,
    entry: {
      label: "edit",
      undo: () => {
        log.push("undo-second");
      },
      redo: () => {
        log.push("redo-second");
      },
    },
  });
  assert.equal(stack.undo(), true);
  assert.deepEqual(log, ["undo-first"]);
  assert.equal(stack.redo(), true);
  assert.deepEqual(log, ["undo-first", "redo-second"]);
  await new Promise<void>((resolve) => {
    setTimeout(resolve, 60);
  });
});

test("clear drops past and future", () => {
  const stack = new UndoStack();
  stack.push({
    label: "A",
    undo: () => {},
    redo: () => {},
  });
  stack.undo();
  stack.clear();
  assert.equal(stack.canUndo(), false);
  assert.equal(stack.canRedo(), false);
});
