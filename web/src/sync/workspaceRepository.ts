import { match } from "ts-pattern";
import { tablesFromSnapshot } from "../domain/planTables.ts";
import { rowsBy } from "../domain/rows.ts";
import {
  planUri,
  STARTER_PLAN_NAME,
  serverNameOf,
  starterTracks,
} from "../domain/starterPlan.ts";
import {
  type WorkspaceSnapshot,
  workspaceFromPlans,
} from "../domain/workspace.ts";
import type {
  AccountOutcome,
  ProtocolClient,
  RequestFailure,
  WriteOutcome,
} from "../protocol/client.ts";
import {
  changeSubject,
  describeConflict,
  rejectionReason,
  unsendableReason,
} from "../replica/describe.ts";
import {
  applyChange,
  type Contents,
  type ContentsApplied,
  confirmedContents,
  optimisticContents,
  withPendingEdits,
} from "../replica/optimistic.ts";
import { findCollisions, hasSameRows } from "../replica/reconcile.ts";
import {
  type AccountRecord,
  applyReplicaChange,
  EMPTY_REPLICA,
  nextSequence,
  type OutboxEntry,
  type PlanRecord,
  type Replica,
  type ReplicaChange,
  unsentEditCount,
  type WorkspaceChange,
} from "../replica/replica.ts";
import type { ReplicaStore } from "../replica/replicaStore.ts";
import {
  INITIAL_SCHEDULER_STATE,
  type Moment,
  type Pause,
  retryDelayMs,
  type SchedulerEvent,
  type SyncDepth,
  type SyncOutcome,
  shownPause,
  stepScheduler,
} from "./scheduler.ts";
import type { Cancel, SyncEnvironment } from "./syncEnvironment.ts";
import type {
  AccountPresence,
  Rollback,
  SyncCondition,
  SyncState,
} from "./syncState.ts";

export type ConflictChoice = "mine" | "server";

export type SessionOutcome =
  | AccountOutcome
  | { readonly kind: "storageUnavailable" }
  /** This browser holds the data of another account than the one asked for. */
  | { readonly kind: "otherAccountPresent" };

/** Anything but "accepted" leaves the account's data in place. */
export type SignOutOutcome =
  | SessionOutcome
  /** There are more unsent edits than the caller agreed to lose. */
  | { readonly kind: "unsentEdits" };

type AccountRequest = () => Promise<AccountOutcome>;

/** Redux is L1, the replica store is L2 and the server is L3. */
export type WorkspaceRepository = {
  /** Resolves once L1 holds what this device has stored; syncing goes on. */
  readonly start: () => Promise<void>;
  /** Shows the edit at once and stores it until the server has it. */
  readonly enqueue: (change: WorkspaceChange) => Promise<void>;
  /** The workspace with every edit made so far, including those being stored. */
  readonly contents: () => Contents;
  /** What a change would do to `contents`, without making it. */
  readonly tryChange: (
    contents: Contents,
    change: WorkspaceChange,
  ) => ContentsApplied;
  /** Shows a refused edit among the sync notices. */
  readonly reportRefusal: (change: WorkspaceChange, reason: string) => void;
  /** Calls back whenever the contents change. */
  readonly subscribe: (listener: () => void) => () => void;
  readonly newId: () => string;
  /** Null while neither the server's name nor any plan of the account is known. */
  readonly newPlanId: () => string | null;
  readonly retry: () => void;
  /** Never replaces another account's data: that one has to sign out first. */
  readonly openSession: (
    username: string,
    authenticate: AccountRequest,
  ) => Promise<SessionOutcome>;
  /** Sends a request that only this account's session may make. */
  readonly asAccount: (
    username: string,
    request: AccountRequest,
  ) => Promise<SessionOutcome>;
  /**
   * Ends the session, then deletes everything in L1 and L2. It loses at most
   * `discardableEditCount` unsent edits, whichever tab they come from.
   */
  readonly closeSession: (
    discardableEditCount: number,
    logOut: AccountRequest,
  ) => Promise<SignOutOutcome>;
  readonly resolveConflict: (
    id: string,
    choice: ConflictChoice,
  ) => Promise<void>;
  readonly dismissRejection: () => void;
  readonly stop: () => Promise<void>;
};

export type WorkspaceRepositoryDependencies = {
  readonly client: ProtocolClient;
  /** Null until the client has reached the server once. */
  readonly serverName: () => string | null;
  readonly store: ReplicaStore;
  readonly environment: SyncEnvironment;
  readonly publishWorkspace: (workspace: WorkspaceSnapshot) => void;
  readonly publishSync: (sync: SyncState) => void;
};

/** What a step of the sync reports: go on, or stop with this failure. */
type StepResult = RequestFailure | null;

type PlanListRecord = NonNullable<AccountRecord["planList"]>;

type FreshReads = {
  readonly planList: PlanListRecord | null;
  readonly plans: readonly PlanRecord[];
};

const FOCUS_SYNC_INTERVAL_MS = 15_000;
const MISMATCHES_BEFORE_PAUSE = 5;

/**
 * Fixed, so that the server answers a second device or tab with the first
 * one's result instead of making another starter plan.
 */
const STARTER_KEYS = { plan: "starter-plan", tracks: "starter-tracks" };
const STARTER_ATTEMPTS = 6;

/** "Unmodified" answers only a request that names a version. */
const UNASKED_UNMODIFIED: RequestFailure = {
  kind: "unexpectedReply",
  status: 200,
};

function conditionOf(pause: Pause): SyncCondition {
  return match(pause)
    .returnType<SyncCondition>()
    .with({ kind: "offline" }, ({ pausedAt, retryAfterMs }) => ({
      status: "offline",
      pausedAt,
      retryAfterMs,
    }))
    .with({ kind: "unauthenticated" }, () => ({ status: "unauthenticated" }))
    .with({ kind: "error" }, ({ cause, pausedAt, retryAfterMs }) => ({
      status: "error",
      cause,
      pausedAt,
      retryAfterMs,
    }))
    .exhaustive();
}

/** Stores fresh server state and parks the edits that it collides with. */
function fastForward(
  replica: Replica,
  reads: FreshReads,
  settledKey: string | null,
  environment: SyncEnvironment,
): readonly ReplicaChange[] {
  const { account } = replica;
  if (account === null) {
    return [];
  }
  const settled: readonly ReplicaChange[] =
    settledKey === null
      ? []
      : [{ kind: "dequeue", idempotencyKey: settledKey }];
  const planList = reads.planList ?? account.planList;
  const stored: readonly ReplicaChange[] = [
    { kind: "putAccount", account: { ...account, planList } },
    ...Object.keys(replica.plans)
      .filter((plan) => planList?.plans[plan] === undefined)
      .map((plan): ReplicaChange => ({ kind: "deletePlan", plan })),
    ...reads.plans.map(
      (record): ReplicaChange => ({ kind: "putPlan", record }),
    ),
  ];
  const settledEntry = replica.outbox.find(
    ({ idempotencyKey }) => idempotencyKey === settledKey,
  );
  const confirmed = confirmedContents(replica);
  const withSettled =
    settledEntry === undefined
      ? null
      : applyChange(confirmed, settledEntry.change, settledEntry.enqueuedAtMs);
  const collisions = findCollisions({
    confirmed:
      withSettled?.kind === "applied" ? withSettled.contents : confirmed,
    fresh: confirmedContents(stored.reduce(applyReplicaChange, replica)),
    outbox: replica.outbox.filter((entry) => entry !== settledEntry),
  });
  return [
    ...stored,
    ...settled,
    ...collisions.flatMap(({ entries, rows }): readonly ReplicaChange[] => [
      ...entries.map(
        ({ idempotencyKey }): ReplicaChange => ({
          kind: "dequeue",
          idempotencyKey,
        }),
      ),
      {
        kind: "park",
        conflict: {
          id: environment.newId(),
          parkedAtMs: environment.now(),
          changes: entries.map(({ change }) => change),
          rows: [...rows],
        },
      },
    ]),
  ];
}

export function createWorkspaceRepository(
  dependencies: WorkspaceRepositoryDependencies,
): WorkspaceRepository {
  const { client, store, environment } = dependencies;

  let replica: Replica = EMPTY_REPLICA;
  let scheduler = INITIAL_SCHEDULER_STATE;
  let cancelRetry: Cancel | null = null;
  let lastRejection: Rollback | null = null;
  let isAccountAbsent = false;
  let subscriptions: readonly Cancel[] = [];
  let storage: Promise<unknown> = Promise.resolve();
  let storing: readonly OutboxEntry[] = [];
  let committing: OutboxEntry | null = null;
  let contents: Contents = optimisticContents(EMPTY_REPLICA);
  const listeners = new Set<() => void>();

  const isStopped = (): boolean => scheduler.phase === "stopped";

  const moment = (): Moment => ({
    now: environment.now(),
    random: environment.random(),
  });

  const presentUsername = (): string | null =>
    replica.account?.username ?? null;

  const accountPresence = (): AccountPresence => {
    if (replica.account !== null) {
      return { kind: "present", username: replica.account.username };
    }
    return { kind: isAccountAbsent ? "absent" : "unknown" };
  };

  const publishSync = (): void => {
    const contents = optimisticContents(replica);
    const conflicts = replica.conflicts.map((conflict) =>
      describeConflict(conflict, contents),
    );
    const pause = shownPause(scheduler);
    const isActive = scheduler.phase === "syncing";
    const unpaused: SyncCondition = {
      status: conflicts.length > 0 ? "conflict" : isActive ? "syncing" : "idle",
    };
    dependencies.publishSync({
      ...(pause === null ? unpaused : conditionOf(pause)),
      account: accountPresence(),
      isActive,
      pendingCount: replica.outbox.length,
      unreadableEditCount: replica.unreadableEditCount,
      lastSyncedAt: replica.account?.lastSyncedAtMs ?? null,
      lastRejection,
      conflicts,
      isWorkspaceKnown: (replica.account?.planList ?? null) !== null,
    });
  };

  const refreshContents = (stored: Contents): void => {
    contents = withPendingEdits(stored, storing);
    for (const listener of listeners) {
      listener();
    }
  };

  const adopt = (next: Replica): void => {
    if (replica.account?.username !== next.account?.username) {
      lastRejection = null;
      isAccountAbsent = replica.account !== null && next.account === null;
      storing = [];
    }
    replica = next;
    if (committing !== null) {
      const committed = committing;
      storing = storing.filter((other) => other !== committed);
      committing = null;
    }
    const stored = optimisticContents(replica);
    const { plans, tables } = stored;
    dependencies.publishWorkspace(
      workspaceFromPlans(plans, new Map(Object.entries(tables))),
    );
    refreshContents(stored);
    publishSync();
  };

  /** One storage call at a time, so an older read never replaces a newer one. */
  const withStorage = (run: () => Promise<Replica>): Promise<void> => {
    const result = storage.then(async () => {
      if (!isStopped()) {
        adopt(await run());
      }
    });
    storage = result.catch(() => undefined);
    return result;
  };

  const commit = async (
    plan: (current: Replica) => readonly ReplicaChange[],
  ): Promise<void> => {
    let changed = false;
    await withStorage(() =>
      store.transact((current) => {
        const changes = plan(current);
        changed = changes.length > 0;
        return changes;
      }),
    );
    if (changed) {
      environment.announceChange();
    }
  };

  const rollBack = async (
    entry: OutboxEntry,
    reason: string,
  ): Promise<void> => {
    lastRejection = {
      id: entry.idempotencyKey,
      subject: changeSubject(entry.change, optimisticContents(replica)),
      reason,
    };
    await commit(() => [
      { kind: "dequeue", idempotencyKey: entry.idempotencyKey },
    ]);
  };

  const readWorkspace = async (
    settledKey: string | null,
  ): Promise<StepResult> => {
    const list = await client.readPlanList(
      replica.account?.planList?.version ?? null,
    );
    if (list.kind !== "read" && list.kind !== "unmodified") {
      return list;
    }
    const planList =
      list.kind === "read"
        ? {
            version: list.version,
            plans: rowsBy(list.result, ({ plan }) => plan),
          }
        : null;
    if (planList === null && (replica.account?.planList ?? null) === null) {
      return UNASKED_UNMODIFIED;
    }
    const listed = Object.keys(
      planList?.plans ?? replica.account?.planList?.plans ?? {},
    );
    const outcomes = await Promise.all(
      listed.map(async (plan) => ({
        plan,
        outcome: await client.readSnapshot(
          plan,
          replica.plans[plan]?.version ?? null,
        ),
      })),
    );
    const plans: PlanRecord[] = [];
    for (const { plan, outcome } of outcomes) {
      if (outcome.kind === "read") {
        plans.push({
          plan,
          version: outcome.version,
          tables: tablesFromSnapshot(outcome.result),
        });
      } else if (outcome.kind !== "unmodified" && outcome.kind !== "planGone") {
        return outcome;
      }
    }
    await commit((current) =>
      fastForward(current, { planList, plans }, settledKey, environment),
    );
    return null;
  };

  const readPlan = async (
    plan: string,
    settledKey: string | null,
  ): Promise<StepResult> => {
    const outcome = await client.readSnapshot(plan, null);
    if (outcome.kind === "unmodified") {
      return UNASKED_UNMODIFIED;
    }
    if (outcome.kind !== "read") {
      return outcome;
    }
    const record = {
      plan,
      version: outcome.version,
      tables: tablesFromSnapshot(outcome.result),
    };
    await commit((current) =>
      fastForward(
        current,
        { planList: null, plans: [record] },
        settledKey,
        environment,
      ),
    );
    return null;
  };

  const refresh = (
    { change }: OutboxEntry,
    settledKey: string | null,
  ): Promise<StepResult> =>
    change.scope === "plans"
      ? readWorkspace(settledKey)
      : readPlan(change.plan, settledKey);

  /** Null until the server's state that the change builds on is stored. */
  const confirmedVersion = (change: WorkspaceChange): number | null =>
    change.scope === "plans"
      ? (replica.account?.planList?.version ?? null)
      : (replica.plans[change.plan]?.version ?? null);

  const send = (
    { change, idempotencyKey }: OutboxEntry,
    version: number,
  ): Promise<WriteOutcome> =>
    change.scope === "plans"
      ? client.writePlanCommand(change.command, { idempotencyKey, version })
      : client.writeBacklogCommand(change.plan, change.command, {
          idempotencyKey,
          version,
        });

  const settle = async (
    entry: OutboxEntry,
    version: number,
  ): Promise<StepResult> => {
    const { change, idempotencyKey } = entry;
    const dequeue: ReplicaChange = { kind: "dequeue", idempotencyKey };
    if (change.scope === "plans") {
      return readWorkspace(idempotencyKey);
    }
    const confirmed = replica.plans[change.plan];
    if (confirmed !== undefined && version <= confirmed.version) {
      await commit(() => [dequeue]);
      return null;
    }
    const result = applyChange(
      confirmedContents(replica),
      change,
      entry.enqueuedAtMs,
    );
    const tables =
      result.kind === "applied"
        ? result.contents.tables[change.plan]
        : undefined;
    if (
      confirmed === undefined ||
      version !== confirmed.version + 1 ||
      tables === undefined
    ) {
      return readPlan(change.plan, idempotencyKey);
    }
    await commit(() => [
      { kind: "putPlan", record: { plan: change.plan, version, tables } },
      dequeue,
    ]);
    return null;
  };

  const failOrRollBack = async (
    entry: OutboxEntry,
    failure: RequestFailure,
  ): Promise<StepResult> => {
    if (failure.kind !== "planGone" && failure.kind !== "unsendable") {
      return failure;
    }
    await rollBack(entry, unsendableReason(failure));
    return null;
  };

  const sendOutbox = async (): Promise<StepResult> => {
    let mismatches = 0;
    for (;;) {
      const [entry] = replica.outbox;
      if (entry === undefined || isStopped()) {
        return null;
      }
      const version = confirmedVersion(entry.change);
      if (version === null) {
        const failure = await refresh(entry, null);
        if (failure !== null) {
          const unresolved = await failOrRollBack(entry, failure);
          if (unresolved !== null) {
            return unresolved;
          }
        }
        continue;
      }
      const outcome = await send(entry, version);
      let failure: StepResult;
      if (outcome.kind === "accepted") {
        mismatches = 0;
        failure = await settle(entry, outcome.version);
      } else if (outcome.kind === "rejected") {
        await rollBack(entry, rejectionReason(outcome.rejection));
        failure = null;
      } else if (outcome.kind === "versionMismatch") {
        mismatches += 1;
        failure =
          mismatches > MISMATCHES_BEFORE_PAUSE
            ? { kind: "serverError", retryAfterMs: null }
            : await refresh(entry, null);
      } else {
        failure = await failOrRollBack(entry, outcome);
      }
      if (failure !== null) {
        return failure;
      }
    }
  };

  /** The session cookie decides whose plans the server answers for. */
  const confirmAccount = async (): Promise<StepResult> => {
    const outcome = await client.readProfile();
    if (outcome.kind === "unmodified") {
      return null;
    }
    if (outcome.kind !== "read") {
      return outcome;
    }
    const profile = outcome.result;
    if (
      replica.account?.username !== profile.username ||
      replica.account.timeZone !== profile.timeZone
    ) {
      await withStorage(() => store.activateAccount(profile));
      environment.announceChange();
    }
    return null;
  };

  /**
   * The server starts an account without plans. An untouched `My Plan` is one
   * whose tracks were never added, because the first attempt was cut short.
   */
  const writeStarterPlan = (
    account: AccountRecord,
    planList: PlanListRecord,
  ): Promise<WriteOutcome> | null => {
    const plans = Object.values(planList.plans);
    const [plan] = plans;
    const serverName = dependencies.serverName();
    if (plan === undefined && serverName !== null) {
      return client.writePlanCommand(
        {
          command: "createPlan",
          plan: planUri(account.username, serverName, environment.newId()),
          name: STARTER_PLAN_NAME,
        },
        { idempotencyKey: STARTER_KEYS.plan, version: planList.version },
      );
    }
    const isUnfinished =
      plans.length === 1 &&
      plan?.name === STARTER_PLAN_NAME &&
      replica.plans[plan.plan]?.version === 0;
    return plan === undefined || !isUnfinished
      ? null
      : client.writeBacklogCommand(
          plan.plan,
          starterTracks(
            plan.plan,
            plan.effectiveTimeZone,
            environment.now(),
            environment.newId,
          ),
          { idempotencyKey: STARTER_KEYS.tracks, version: 0 },
        );
  };

  const ensureStarterPlan = async (): Promise<StepResult> => {
    for (let attempt = 0; attempt < STARTER_ATTEMPTS; attempt += 1) {
      const { account, outbox } = replica;
      if (
        account === null ||
        account.planList === null ||
        outbox.length > 0 ||
        isStopped()
      ) {
        return null;
      }
      const outcome = await writeStarterPlan(account, account.planList);
      if (outcome === null) {
        return null;
      }
      if (outcome.kind === "rejected") {
        console.error("The starter plan was refused", outcome.rejection);
        return { kind: "refused" };
      }
      if (outcome.kind !== "accepted" && outcome.kind !== "versionMismatch") {
        return outcome;
      }
      const failure = await readWorkspace(null);
      if (failure !== null) {
        return failure;
      }
      const isStillEmpty =
        Object.keys(replica.account?.planList?.plans ?? {}).length === 0;
      // The receipt of an earlier starter plan, which is gone by now.
      if (outcome.kind === "accepted" && isStillEmpty) {
        return null;
      }
    }
    return { kind: "serverError", retryAfterMs: null };
  };

  const syncOnce = async (depth: SyncDepth): Promise<StepResult> => {
    await withStorage(() => store.load());
    const failure =
      (await confirmAccount()) ??
      (await sendOutbox()) ??
      (depth === "sendAndRead" || (replica.account?.planList ?? null) === null
        ? ((await readWorkspace(null)) ??
          (await sendOutbox()) ??
          (await ensureStarterPlan()))
        : null);
    if (failure !== null) {
      return failure;
    }
    await commit(({ account }) =>
      account === null
        ? []
        : [
            {
              kind: "putAccount",
              account: { ...account, lastSyncedAtMs: environment.now() },
            },
          ],
    );
    return null;
  };

  const runSync = (depth: SyncDepth): void => {
    let outcome: SyncOutcome = { kind: "storageUnavailable" };
    environment
      .withSyncLock(async () => {
        outcome = (await syncOnce(depth)) ?? { kind: "succeeded" };
      })
      .catch((error: unknown) => {
        outcome = { kind: "storageUnavailable" };
        console.error("Sync stopped on a local failure", error);
      })
      .finally(() => {
        if (outcome.kind === "unauthenticated" && replica.account === null) {
          isAccountAbsent = true;
        }
        dispatch({ kind: "finished", outcome, moment: moment() });
      });
  };

  /** The retry timer belongs to the paused state and ends with it. */
  const dispatch = (event: SchedulerEvent): void => {
    const { state, run } = stepScheduler(scheduler, event);
    if (state === scheduler) {
      return;
    }
    scheduler = state;
    cancelRetry?.();
    const delayMs = retryDelayMs(state);
    cancelRetry =
      delayMs === null
        ? null
        : environment.setTimer(delayMs, () => {
            dispatch({ kind: "retryTimerElapsed" });
          });
    if (!isStopped()) {
      publishSync();
    }
    if (run !== null) {
      runSync(run);
    }
  };

  const enqueueAll = (
    changes: readonly WorkspaceChange[],
    current: Replica,
  ): readonly ReplicaChange[] =>
    changes.map((change, index) => ({
      kind: "enqueue",
      entry: {
        idempotencyKey: environment.newId(),
        sequence: nextSequence(current) + index,
        enqueuedAtMs: environment.now(),
        change,
      },
    }));

  const sendStoredEdits = (): void => {
    if (replica.outbox.length > 0) {
      dispatch({ kind: "editStored" });
    }
  };

  /** The storage may show that another tab has signed in or out. */
  const followAccount = (before: string | null): void => {
    const after = presentUsername();
    if (before !== after) {
      dispatch({ kind: after === null ? "signedOut" : "signedIn" });
    }
  };

  const loadAndFollow = async (): Promise<void> => {
    const before = presentUsername();
    await withStorage(() => store.load());
    followAccount(before);
  };

  const followOtherTab = async (): Promise<void> => {
    await loadAndFollow();
    if (
      replica.account !== null &&
      shownPause(scheduler)?.kind === "unauthenticated"
    ) {
      // The other tab may have a new session, which this one shares.
      dispatch({ kind: "retryRequested" });
    } else {
      sendStoredEdits();
    }
  };

  const listen = (): readonly Cancel[] => [
    environment.onChangeElsewhere(() => {
      followOtherTab().catch(reportStorage);
    }),
    environment.onOnline(() => {
      dispatch({ kind: "retryRequested" });
    }),
    environment.onOffline(() => {
      dispatch({ kind: "connectionLost", moment: moment() });
    }),
    environment.onFocus(() => {
      const lastSyncedAt = replica.account?.lastSyncedAtMs ?? 0;
      dispatch({
        kind: "focused",
        isStale: environment.now() - lastSyncedAt > FOCUS_SYNC_INTERVAL_MS,
      });
    }),
  ];

  const reportStorage = (error: unknown): void => {
    console.error("The device's storage is unavailable", error);
    dispatch({ kind: "storageFailed", moment: moment() });
  };

  const underSyncLock = <Result>(run: () => Promise<Result>): Promise<Result> =>
    new Promise((resolve, reject) => {
      environment
        .withSyncLock(async () => {
          resolve(await run());
        })
        .catch(reject);
    });

  /**
   * The lock keeps a sync of the old session from storing its answer later, and
   * the other tabs from changing the account meanwhile.
   */
  const withAccountLocked = async <Outcome>(
    run: () => Promise<Outcome>,
  ): Promise<Outcome | { readonly kind: "storageUnavailable" }> => {
    try {
      return await underSyncLock(async () => {
        await loadAndFollow();
        return run();
      });
    } catch (error) {
      reportStorage(error);
      return { kind: "storageUnavailable" };
    }
  };

  const openSession = async (
    username: string,
    authenticate: AccountRequest,
  ): Promise<SessionOutcome> => {
    const outcome = await withAccountLocked<SessionOutcome>(async () => {
      if (replica.account !== null && replica.account.username !== username) {
        return { kind: "otherAccountPresent" };
      }
      const answer = await authenticate();
      if (answer.kind === "accepted") {
        isAccountAbsent = false;
        await confirmAccount();
      }
      return answer;
    });
    if (outcome.kind === "accepted") {
      dispatch({ kind: "signedIn" });
    }
    return outcome;
  };

  const closeSession = (
    discardableEditCount: number,
    logOut: AccountRequest,
  ): Promise<SignOutOutcome> => {
    const confirmed = replica;
    const confirmedEdits = new Set(
      confirmed.outbox.map((entry) => entry.idempotencyKey),
    );
    const confirmedConflicts = new Set(
      confirmed.conflicts.map((conflict) => conflict.id),
    );
    const isDisposable = (current: Replica): boolean =>
      unsentEditCount(current) <= discardableEditCount &&
      current.outbox.every((entry) =>
        confirmedEdits.has(entry.idempotencyKey),
      ) &&
      current.conflicts.every((conflict) =>
        confirmedConflicts.has(conflict.id),
      ) &&
      current.unreadableEditCount <= confirmed.unreadableEditCount;
    const username = presentUsername();
    return withAccountLocked<SignOutOutcome>(async () => {
      if (replica.account !== null && replica.account.username !== username) {
        return { kind: "otherAccountPresent" };
      }
      if (!isDisposable(replica)) {
        return { kind: "unsentEdits" };
      }
      const outcome = await logOut();
      if (outcome.kind !== "accepted" && outcome.kind !== "unauthenticated") {
        return outcome;
      }
      await withStorage(() => store.clear(isDisposable));
      if (!isDisposable(replica)) {
        // Stored during the request. The session is over, but its edits stay.
        dispatch({ kind: "retryRequested" });
        return { kind: "unsentEdits" };
      }
      isAccountAbsent = true;
      environment.announceChange();
      dispatch({ kind: "signedOut" });
      return { kind: "accepted" };
    });
  };

  const commitEdit = async (
    plan: (current: Replica) => readonly ReplicaChange[],
  ): Promise<void> => {
    const before = presentUsername();
    try {
      await commit(plan);
    } catch (error) {
      reportStorage(error);
      return;
    }
    followAccount(before);
    sendStoredEdits();
  };

  return {
    start: async () => {
      subscriptions = listen();
      try {
        await withStorage(() => store.load());
      } catch (error) {
        reportStorage(error);
        return;
      }
      dispatch({ kind: "loaded" });
    },
    enqueue: async (change) => {
      const author = presentUsername();
      const edit: OutboxEntry = {
        idempotencyKey: environment.newId(),
        sequence: 0,
        enqueuedAtMs: environment.now(),
        change,
      };
      const settle = (): void => {
        storing = storing.filter((other) => other !== edit);
      };
      if (author !== null) {
        storing = [...storing, edit];
        refreshContents(optimisticContents(replica));
      }
      await commitEdit((current) => {
        committing = edit;
        const before = optimisticContents(current);
        const result = applyChange(before, change, edit.enqueuedAtMs);
        const isNoOp =
          result.kind === "applied" && hasSameRows(before, result.contents);
        return current.account === null ||
          current.account.username !== author ||
          isNoOp
          ? []
          : [
              {
                kind: "enqueue",
                entry: { ...edit, sequence: nextSequence(current) },
              },
            ];
      });
      if (committing === edit) {
        committing = null;
      }
      settle();
      refreshContents(optimisticContents(replica));
    },
    contents: () => contents,
    tryChange: (from, change) => applyChange(from, change, environment.now()),
    reportRefusal: (change, reason) => {
      lastRejection = {
        id: environment.newId(),
        subject: changeSubject(change, contents),
        reason,
      };
      publishSync();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    newId: environment.newId,
    newPlanId: () => {
      const username = presentUsername();
      if (username === null) {
        return null;
      }
      const [known] = Object.keys(contents.plans);
      const serverName =
        (known === undefined ? null : serverNameOf(known)) ??
        dependencies.serverName();
      return serverName === null
        ? null
        : planUri(username, serverName, environment.newId());
    },
    retry: () => {
      dispatch({ kind: "retryRequested" });
    },
    openSession,
    asAccount: (username, request) =>
      withAccountLocked<SessionOutcome>(async () =>
        presentUsername() === username
          ? request()
          : { kind: "otherAccountPresent" },
      ),
    closeSession,
    resolveConflict: (id, choice) => {
      const author = presentUsername();
      return commitEdit((current) => {
        const conflict = current.conflicts.find((other) => other.id === id);
        return conflict === undefined ||
          current.account === null ||
          current.account.username !== author
          ? []
          : [
              { kind: "unpark", id },
              ...(choice === "mine"
                ? enqueueAll(conflict.changes, current)
                : []),
            ];
      });
    },
    dismissRejection: () => {
      lastRejection = null;
      publishSync();
    },
    stop: async () => {
      dispatch({ kind: "stopped" });
      for (const unsubscribe of subscriptions) {
        unsubscribe();
      }
      await storage;
      await store.close();
    },
  };
}
