import assert from "node:assert/strict";
import { test } from "node:test";
import { IntentBus } from "../../src/intent/bus.ts";
import { loadFocusOpen, saveFocusOpen } from "../../src/persist/focus.ts";

function memoryStorage(): {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
} {
  const map = new Map<string, string>();
  return {
    getItem(key) {
      return map.get(key) ?? null;
    },
    setItem(key, value) {
      map.set(key, value);
    },
  };
}

test("loadFocusOpen defaults to closed when unset", () => {
  assert.equal(loadFocusOpen("plan/abc", memoryStorage()), false);
});

test("saveFocusOpen round-trips closed and open", () => {
  const storage = memoryStorage();
  saveFocusOpen("plan/abc", false, storage);
  assert.equal(loadFocusOpen("plan/abc", storage), false);
  saveFocusOpen("plan/abc", true, storage);
  assert.equal(loadFocusOpen("plan/abc", storage), true);
});

test("IntentBus delivers to subscribers", () => {
  const bus = new IntentBus();
  const seen: string[] = [];
  const stopNow = bus.subscribe({
    kind: "jumpToNow",
    listener: (intent) => {
      seen.push(intent.kind);
    },
  });
  const stopToggle = bus.subscribe({
    kind: "toggleFocus",
    listener: (intent) => {
      seen.push(intent.kind);
    },
  });
  bus.publish({ kind: "jumpToNow" });
  bus.publish({ kind: "toggleFocus" });
  stopNow();
  stopToggle();
  bus.publish({ kind: "jumpToNow" });
  assert.deepEqual(seen, ["jumpToNow", "toggleFocus"]);
});

test("IntentBus delivers jumpToCycle", () => {
  const bus = new IntentBus();
  const seen: string[] = [];
  bus.subscribe({
    kind: "jumpToCycle",
    listener: (intent) => {
      seen.push(intent.cycle);
    },
  });
  bus.publish({ kind: "jumpToCycle", cycle: "cycle-1" });
  assert.deepEqual(seen, ["cycle-1"]);
});
