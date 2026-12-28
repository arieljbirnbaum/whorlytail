import { describe, expect, test } from "vitest";
import {
  type Pause,
  retryDelayMs,
  type SchedulerEvent,
  type SchedulerState,
  type SyncDepth,
  shownPause,
  stepScheduler,
} from "../../src/sync/scheduler.ts";

const MOMENT = { now: 1_000, random: 0 };
const LOADED: SchedulerEvent = { kind: "loaded" };
const EDIT: SchedulerEvent = { kind: "editStored" };
const RETRY: SchedulerEvent = { kind: "retryRequested" };
const TIMER: SchedulerEvent = { kind: "retryTimerElapsed" };
const LOST: SchedulerEvent = { kind: "connectionLost", moment: MOMENT };
const STORAGE_FAILED: SchedulerEvent = {
  kind: "storageFailed",
  moment: MOMENT,
};
const FOCUS: SchedulerEvent = { kind: "focused", isStale: false };
const STALE_FOCUS: SchedulerEvent = { kind: "focused", isStale: true };
const SIGNED_IN: SchedulerEvent = { kind: "signedIn" };
const SIGNED_OUT: SchedulerEvent = { kind: "signedOut" };
const STOP: SchedulerEvent = { kind: "stopped" };
const SUCCEEDED: SchedulerEvent = {
  kind: "finished",
  outcome: { kind: "succeeded" },
  moment: MOMENT,
};
const UNREACHABLE: SchedulerEvent = {
  kind: "finished",
  outcome: { kind: "unreachable" },
  moment: MOMENT,
};

const LOADING: SchedulerState = { phase: "loading" };
const RESTING: SchedulerState = { phase: "resting" };
const SYNCING: SchedulerState = {
  phase: "syncing",
  leaving: null,
  interruption: null,
  next: null,
  failures: 0,
};
const OFFLINE: Pause = { kind: "offline", pausedAt: 1_000, retryAfterMs: null };
const RATE_LIMITED: Pause = {
  kind: "error",
  cause: "rateLimited",
  pausedAt: 1_000,
  retryAfterMs: 12_000,
};

function paused(pause: Pause): SchedulerState {
  return { phase: "paused", pause, failures: 1 };
}

function stateAfter(
  state: SchedulerState,
  events: readonly SchedulerEvent[],
): SchedulerState {
  return events.reduce(
    (current, event) => stepScheduler(current, event).state,
    state,
  );
}

describe("what starts a sync", () => {
  test.each<[string, SchedulerState, SchedulerEvent, SyncDepth]>([
    ["storage was read", LOADING, LOADED, "sendAndRead"],
    ["an edit", RESTING, EDIT, "send"],
    ["Retry", RESTING, RETRY, "sendAndRead"],
    ["focus on old data", RESTING, STALE_FOCUS, "sendAndRead"],
    ["Retry offline", paused(OFFLINE), RETRY, "sendAndRead"],
    ["the timer", paused(RATE_LIMITED), TIMER, "sendAndRead"],
    ["a log-in", paused({ kind: "unauthenticated" }), SIGNED_IN, "sendAndRead"],
    [
      "a log-in that a rate limit let through",
      paused(RATE_LIMITED),
      SIGNED_IN,
      "sendAndRead",
    ],
    [
      "focus after signing in",
      paused({ kind: "unauthenticated" }),
      FOCUS,
      "sendAndRead",
    ],
  ])("%s", (_name, state, event, run) => {
    const step = stepScheduler(state, event);
    expect(step.run).toBe(run);
    expect(step.state.phase).toBe("syncing");
  });
});

describe("signing out", () => {
  test.each<[string, SchedulerState, readonly SchedulerEvent[]]>([
    ["at rest", RESTING, [SIGNED_OUT]],
    ["offline", paused(OFFLINE), [SIGNED_OUT]],
    ["during a rate limit", paused(RATE_LIMITED), [SIGNED_OUT]],
    ["during a sync", SYNCING, [SIGNED_OUT, SUCCEEDED]],
    ["during a sync with an edit", SYNCING, [EDIT, SIGNED_OUT, SUCCEEDED]],
  ])("%s waits for a log-in", (_name, state, events) => {
    const after = stateAfter(state, events);
    expect(shownPause(after)).toEqual({ kind: "unauthenticated" });
    expect(retryDelayMs(after)).toBeNull();
  });

  test("then logging in during the same sync reads again", () => {
    const after = stateAfter(SYNCING, [SIGNED_OUT, SIGNED_IN]);
    expect(stepScheduler(after, SUCCEEDED).run).toBe("sendAndRead");
  });
});

describe("what changes nothing", () => {
  test.each<[string, SchedulerState, SchedulerEvent]>([
    ["an edit before storage was read", LOADING, EDIT],
    ["focus before storage was read", LOADING, STALE_FOCUS],
    ["focus on fresh data", RESTING, FOCUS],
    ["focus during a sync", SYNCING, STALE_FOCUS],
    ["an edit while offline", paused(OFFLINE), EDIT],
    ["focus while offline", paused(OFFLINE), STALE_FOCUS],
    ["Retry under a rate limit", paused(RATE_LIMITED), RETRY],
    ["a lost connection under a rate limit", paused(RATE_LIMITED), LOST],
    ["anything after stopping", { phase: "stopped" }, RETRY],
    ["a sync that ends after stopping", { phase: "stopped" }, UNREACHABLE],
  ])("%s", (_name, state, event) => {
    const step = stepScheduler(state, event);
    expect(step.state).toBe(state);
    expect(step.run).toBeNull();
  });
});

describe("during a sync", () => {
  test("nothing starts a second one", () => {
    for (const event of [EDIT, RETRY, LOST, STORAGE_FAILED]) {
      expect(stepScheduler(SYNCING, event).run).toBeNull();
    }
  });

  test("an edit runs next, and a wish to read is not weakened by it", () => {
    expect(stepScheduler(stateAfter(SYNCING, [EDIT]), SUCCEEDED).run).toBe(
      "send",
    );
    expect(
      stepScheduler(stateAfter(SYNCING, [RETRY, EDIT]), SUCCEEDED).run,
    ).toBe("sendAndRead");
  });

  test("a failure drops what was to run next", () => {
    const step = stepScheduler(stateAfter(SYNCING, [EDIT]), UNREACHABLE);
    expect(step.state.phase).toBe("paused");
    expect(step.run).toBeNull();
  });

  test("a lost connection outlasts a sync that still succeeds", () => {
    const lost = stateAfter(SYNCING, [LOST]);
    expect(shownPause(lost)).toEqual(OFFLINE);
    expect(stateAfter(lost, [SUCCEEDED])).toMatchObject({
      phase: "paused",
      pause: OFFLINE,
    });
  });

  test("a connection that came back does not", () => {
    const step = stepScheduler(stateAfter(SYNCING, [LOST, RETRY]), SUCCEEDED);
    expect(step.run).toBe("sendAndRead");
    expect(stateAfter(step.state, [SUCCEEDED])).toEqual(RESTING);
  });

  test("a storage failure outlasts a returning connection", () => {
    expect(
      stateAfter(SYNCING, [STORAGE_FAILED, RETRY, SUCCEEDED]),
    ).toMatchObject({
      phase: "paused",
      pause: { cause: "storage" },
    });
  });
});

describe("pauses", () => {
  test("the old pause shows until a sync succeeds", () => {
    const retrying = stateAfter(paused(OFFLINE), [RETRY]);
    expect(shownPause(retrying)).toEqual(OFFLINE);
    expect(shownPause(stateAfter(retrying, [SUCCEEDED]))).toBeNull();
  });

  test("the wait doubles with each failure and starts over after a success", () => {
    const once = stateAfter(SYNCING, [UNREACHABLE]);
    const twice = stateAfter(once, [TIMER, UNREACHABLE]);
    const recovered = stateAfter(twice, [TIMER, SUCCEEDED, RETRY, UNREACHABLE]);
    expect([once, twice, recovered].map(retryDelayMs)).toEqual([
      1_000, 2_000, 1_000,
    ]);
  });

  test.each<[SchedulerEvent, number | null]>([
    [
      {
        kind: "finished",
        outcome: { kind: "rateLimited", retryAfterMs: 200 },
        moment: MOMENT,
      },
      200,
    ],
    [
      {
        kind: "finished",
        outcome: { kind: "serverError", retryAfterMs: 5_000 },
        moment: MOMENT,
      },
      5_000,
    ],
    [
      {
        kind: "finished",
        outcome: { kind: "serverError", retryAfterMs: 200 },
        moment: MOMENT,
      },
      1_000,
    ],
    [
      {
        kind: "finished",
        outcome: { kind: "unauthenticated" },
        moment: MOMENT,
      },
      null,
    ],
  ])("%j", (event, delayMs) => {
    expect(retryDelayMs(stateAfter(SYNCING, [event]))).toBe(delayMs);
  });

  test("stopping ends any state", () => {
    for (const state of [LOADING, RESTING, SYNCING, paused(OFFLINE)]) {
      expect(stateAfter(state, [STOP])).toEqual({ phase: "stopped" });
    }
  });
});
