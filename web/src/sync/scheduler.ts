import { match, P } from "ts-pattern";
import type { RequestFailure } from "../protocol/client.ts";
import { backoffDelayMs } from "./backoff.ts";
import type { SyncErrorCause } from "./syncState.ts";

/** "send" drains the outbox; "sendAndRead" also asks for the latest plans. */
export type SyncDepth = "send" | "sendAndRead";

/** Why syncing waits. A null `retryAfterMs` waits for the connection. */
export type Pause =
  | {
      readonly kind: "offline";
      readonly pausedAt: number;
      readonly retryAfterMs: number | null;
    }
  | { readonly kind: "unauthenticated" }
  | {
      readonly kind: "error";
      readonly cause: SyncErrorCause;
      readonly pausedAt: number;
      readonly retryAfterMs: number;
    };

export type SchedulerState =
  /** The device's storage has not been read yet. */
  | { readonly phase: "loading" }
  | { readonly phase: "resting" }
  | {
      readonly phase: "syncing";
      /** The pause this sync tries to end; it shows until the sync succeeds. */
      readonly leaving: Pause | null;
      /** What went wrong beside the sync, and holds even if it succeeds. */
      readonly interruption: Pause | null;
      readonly next: SyncDepth | null;
      readonly failures: number;
    }
  | {
      readonly phase: "paused";
      readonly pause: Pause;
      readonly failures: number;
    }
  | { readonly phase: "stopped" };

/** `random` is from 0 to 1 and spreads the retries of many clients. */
export type Moment = { readonly now: number; readonly random: number };

export type SyncOutcome =
  | { readonly kind: "succeeded" }
  | { readonly kind: "storageUnavailable" }
  | RequestFailure;

export type SchedulerEvent =
  | { readonly kind: "loaded" }
  | { readonly kind: "editStored" }
  /** The user asked, or the connection came back. */
  | { readonly kind: "retryRequested" }
  | { readonly kind: "retryTimerElapsed" }
  | { readonly kind: "signedIn" }
  | { readonly kind: "signedOut" }
  | { readonly kind: "focused"; readonly isStale: boolean }
  | { readonly kind: "connectionLost"; readonly moment: Moment }
  | { readonly kind: "storageFailed"; readonly moment: Moment }
  | {
      readonly kind: "finished";
      readonly outcome: SyncOutcome;
      readonly moment: Moment;
    }
  | { readonly kind: "stopped" };

export type SchedulerStep = {
  readonly state: SchedulerState;
  /** The sync to start now, if any. */
  readonly run: SyncDepth | null;
};

type Resting = Extract<SchedulerState, { readonly phase: "resting" }>;
type Syncing = Extract<SchedulerState, { readonly phase: "syncing" }>;
type Paused = Extract<SchedulerState, { readonly phase: "paused" }>;

export const INITIAL_SCHEDULER_STATE: SchedulerState = { phase: "loading" };

const RESTING: Resting = { phase: "resting" };
const SIGNED_OUT: Paused = {
  phase: "paused",
  pause: { kind: "unauthenticated" },
  failures: 0,
};

function stay(state: SchedulerState): SchedulerStep {
  return { state, run: null };
}

function startSync(
  leaving: Pause | null,
  failures: number,
  depth: SyncDepth,
): SchedulerStep {
  return {
    state: {
      phase: "syncing",
      leaving,
      interruption: null,
      next: null,
      failures,
    },
    run: depth,
  };
}

function leavePause({ pause, failures }: Paused): SchedulerStep {
  return startSync(pause, failures, "sendAndRead");
}

function isRateLimited(pause: Pause): boolean {
  return pause.kind === "error" && pause.cause === "rateLimited";
}

function offlineUntilOnline({ now }: Moment): Pause {
  return { kind: "offline", pausedAt: now, retryAfterMs: null };
}

function pauseAfter(
  outcome: Exclude<SyncOutcome, { readonly kind: "succeeded" }>,
  failures: number,
  { now, random }: Moment,
): Pause {
  const backoffMs = backoffDelayMs(failures, random);
  const error = (cause: SyncErrorCause, retryAfterMs: number): Pause => ({
    kind: "error",
    cause,
    pausedAt: now,
    retryAfterMs,
  });
  return match(outcome)
    .returnType<Pause>()
    .with({ kind: "unreachable" }, () => ({
      kind: "offline",
      pausedAt: now,
      retryAfterMs: backoffMs,
    }))
    .with({ kind: "unauthenticated" }, () => ({ kind: "unauthenticated" }))
    .with({ kind: "rateLimited" }, ({ retryAfterMs }) =>
      error("rateLimited", retryAfterMs),
    )
    .with({ kind: "serverError" }, ({ retryAfterMs }) =>
      error("server", Math.max(retryAfterMs ?? 0, backoffMs)),
    )
    .with({ kind: "misconfigured" }, () => error("misconfigured", backoffMs))
    .with({ kind: "storageUnavailable" }, () => error("storage", backoffMs))
    .with(
      { kind: "refused" },
      { kind: "planGone" },
      { kind: "unsendable" },
      { kind: "unexpectedReply" },
      () => error("refused", backoffMs),
    )
    .exhaustive();
}

function pausedAfter(
  outcome: Exclude<SyncOutcome, { readonly kind: "succeeded" }>,
  earlierFailures: number,
  moment: Moment,
): SchedulerStep {
  const failures = earlierFailures + 1;
  return stay({
    phase: "paused",
    pause: pauseAfter(outcome, failures, moment),
    failures,
  });
}

function whileLoading(
  state: SchedulerState,
  event: SchedulerEvent,
): SchedulerStep {
  return match(event)
    .with({ kind: "loaded" }, () => startSync(null, 0, "sendAndRead"))
    .with({ kind: "storageFailed" }, ({ moment }) =>
      pausedAfter({ kind: "storageUnavailable" }, 0, moment),
    )
    .otherwise(() => stay(state));
}

function whileResting(state: Resting, event: SchedulerEvent): SchedulerStep {
  return match(event)
    .with({ kind: "editStored" }, () => startSync(null, 0, "send"))
    .with(
      { kind: "retryRequested" },
      { kind: "focused", isStale: true },
      { kind: "signedIn" },
      () => startSync(null, 0, "sendAndRead"),
    )
    .with({ kind: "signedOut" }, () => stay(SIGNED_OUT))
    .with({ kind: "connectionLost" }, ({ moment }) =>
      stay({
        phase: "paused",
        pause: offlineUntilOnline(moment),
        failures: 0,
      }),
    )
    .with({ kind: "storageFailed" }, ({ moment }) =>
      pausedAfter({ kind: "storageUnavailable" }, 0, moment),
    )
    .otherwise(() => stay(state));
}

function whilePaused(state: Paused, event: SchedulerEvent): SchedulerStep {
  if (event.kind === "retryTimerElapsed") {
    return leavePause(state);
  }
  if (event.kind === "signedIn") {
    return startSync(null, 0, "sendAndRead");
  }
  if (event.kind === "signedOut") {
    return stay(SIGNED_OUT);
  }
  // Only the server's own wait ends a rate limit.
  if (isRateLimited(state.pause)) {
    return stay(state);
  }
  return match(event)
    .with({ kind: "retryRequested" }, () => leavePause(state))
    .with({ kind: "focused" }, () =>
      state.pause.kind === "unauthenticated" ? leavePause(state) : stay(state),
    )
    .with({ kind: "connectionLost" }, ({ moment }) =>
      stay({ ...state, pause: offlineUntilOnline(moment) }),
    )
    .with({ kind: "storageFailed" }, ({ moment }) =>
      pausedAfter({ kind: "storageUnavailable" }, state.failures, moment),
    )
    .otherwise(() => stay(state));
}

function afterSuccess({ interruption, next }: Syncing): SchedulerStep {
  if (interruption !== null) {
    return stay({ phase: "paused", pause: interruption, failures: 0 });
  }
  return next === null ? stay(RESTING) : startSync(null, 0, next);
}

function whileSyncing(state: Syncing, event: SchedulerEvent): SchedulerStep {
  return match(event)
    .with({ kind: "editStored" }, () =>
      stay({ ...state, next: state.next ?? "send" }),
    )
    .with({ kind: "retryRequested" }, () =>
      stay({
        ...state,
        next: "sendAndRead",
        interruption:
          state.interruption?.kind === "offline" ? null : state.interruption,
      }),
    )
    .with({ kind: "signedIn" }, () =>
      stay({
        ...state,
        leaving: null,
        next: "sendAndRead",
        interruption:
          state.interruption?.kind === "unauthenticated"
            ? null
            : state.interruption,
      }),
    )
    .with({ kind: "signedOut" }, () =>
      stay({ ...state, next: null, interruption: SIGNED_OUT.pause }),
    )
    .with({ kind: "connectionLost" }, ({ moment }) =>
      stay({ ...state, interruption: offlineUntilOnline(moment) }),
    )
    .with({ kind: "storageFailed" }, ({ moment }) =>
      stay({
        ...state,
        interruption: pauseAfter({ kind: "storageUnavailable" }, 1, moment),
      }),
    )
    .with({ kind: "finished", outcome: { kind: "succeeded" } }, () =>
      afterSuccess(state),
    )
    .with(
      { kind: "finished", outcome: { kind: P.not("succeeded") } },
      ({ outcome, moment }) => pausedAfter(outcome, state.failures, moment),
    )
    .otherwise(() => stay(state));
}

/** An event that changes nothing returns the same state object. */
export function stepScheduler(
  state: SchedulerState,
  event: SchedulerEvent,
): SchedulerStep {
  if (event.kind === "stopped") {
    return stay({ phase: "stopped" });
  }
  return match(state)
    .returnType<SchedulerStep>()
    .with({ phase: "loading" }, (loading) => whileLoading(loading, event))
    .with({ phase: "resting" }, (resting) => whileResting(resting, event))
    .with({ phase: "syncing" }, (syncing) => whileSyncing(syncing, event))
    .with({ phase: "paused" }, (paused) => whilePaused(paused, event))
    .with({ phase: "stopped" }, stay)
    .exhaustive();
}

/** The pause to show, including one that a running sync has yet to end. */
export function shownPause(state: SchedulerState): Pause | null {
  return match(state)
    .returnType<Pause | null>()
    .with({ phase: "paused" }, ({ pause }) => pause)
    .with(
      { phase: "syncing" },
      ({ interruption, leaving }) => interruption ?? leaving,
    )
    .with(
      { phase: "loading" },
      { phase: "resting" },
      { phase: "stopped" },
      () => null,
    )
    .exhaustive();
}

export function retryDelayMs(state: SchedulerState): number | null {
  return state.phase === "paused" && state.pause.kind !== "unauthenticated"
    ? state.pause.retryAfterMs
    : null;
}
