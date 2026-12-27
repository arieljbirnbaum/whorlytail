import { describe, expect, test } from "vitest";
import {
  INITIAL_SYNC_STATE,
  type SyncCondition,
  type SyncErrorCause,
} from "../../src/sync/syncState.ts";
import { syncIndicator } from "../../src/sync/ui/syncIndicator.ts";

function labelOf(condition: SyncCondition, unreadableEditCount: number) {
  const sync = {
    ...INITIAL_SYNC_STATE,
    ...condition,
    unreadableEditCount,
    isWorkspaceKnown: true,
  };
  return syncIndicator(sync, false)?.label ?? null;
}

describe("edits that cannot be read", () => {
  test("show while nothing else is wrong", () => {
    expect(labelOf({ status: "idle" }, 0)).toBeNull();
    expect(labelOf({ status: "idle" }, 1)).toBe("1 edit can't be read");
    expect(labelOf({ status: "syncing" }, 2)).toBe("2 edits can't be read");
  });

  test("give way to a pause", () => {
    expect(
      labelOf({ status: "offline", pausedAt: 0, retryAfterMs: null }, 1),
    ).toBe("Offline");
  });
});

test("missing server settings have their own label and a Retry", () => {
  const condition: SyncCondition = {
    status: "error",
    cause: "misconfigured",
    pausedAt: 0,
    retryAfterMs: 1_000,
  };
  const sync = { ...INITIAL_SYNC_STATE, ...condition };
  expect(syncIndicator(sync, false)).toMatchObject({
    label: "Server settings missing",
    icon: "warning",
    action: { label: "Retry", icon: null },
  });
});

test("a first load says so at once, a later sync only once it is slow", () => {
  const syncing: SyncCondition = { status: "syncing" };
  const sync = { ...INITIAL_SYNC_STATE, ...syncing };
  const known = { ...sync, isWorkspaceKnown: true };
  expect(syncIndicator(sync, false)).toMatchObject({
    icon: "sync",
    label: "Loading…",
  });
  expect(syncIndicator(known, false)).toBeNull();
  expect(syncIndicator(known, true)).toMatchObject({
    icon: "sync",
    label: "Syncing…",
  });
});

test.each<[SyncErrorCause, string]>([
  ["server", "pause"],
  ["rateLimited", "pause"],
  ["refused", "warning"],
  ["storage", "warning"],
])("an error of cause %s shows the %s icon", (cause, icon) => {
  const condition: SyncCondition = {
    status: "error",
    cause,
    pausedAt: 0,
    retryAfterMs: 1_000,
  };
  expect(
    syncIndicator({ ...INITIAL_SYNC_STATE, ...condition }, false)?.icon,
  ).toBe(icon);
});
