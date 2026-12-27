import { match } from "ts-pattern";
import { tablesFromSnapshot } from "../domain/planTables.ts";
import { rowsBy } from "../domain/rows.ts";
import {
  type WorkspaceSnapshot,
  workspaceFromPlans,
} from "../domain/workspace.ts";
import type {
  ProtocolClient,
  RequestFailure,
  WriteOutcome,
} from "../protocol/client.ts";
import {
  changeSubject,
  describeConflict,
  refusalReason,
  rejectionReason,
} from "../replica/describe.ts";
import {
  applyChange,
  confirmedContents,
  optimisticContents,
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
  type WorkspaceChange,
} from "../replica/replica.ts";
import type { ReplicaStore } from "../replica/replicaStore.ts";
import { backoffDelayMs } from "./backoff.ts";
import type { Cancel, SyncEnvironment } from "./syncEnvironment.ts";
import {
  INITIAL_SYNC_STATE,
  type Rollback,
  type SyncErrorCause,
  type SyncState,
} from "./syncState.ts";

export type ConflictChoice = "mine" | "server";

/** Redux is L1, the replica store is L2 and the server is L3. */
export type WorkspaceRepository = {
  /** Resolves once L1 holds what this device has stored; syncing goes on. */
  readonly start: () => Promise<void>;
  /** Shows the edit at once and stores it until the server has it. */
  readonly enqueue: (change: WorkspaceChange) => Promise<void>;
  readonly retry: () => void;
  readonly resolveConflict: (
    id: string,
    choice: ConflictChoice,
  ) => Promise<void>;
  readonly dismissRejection: () => void;
  readonly stop: () => Promise<void>;
};

export type WorkspaceRepositoryDependencies = {
  readonly client: ProtocolClient;
  readonly store: ReplicaStore;
  readonly environment: SyncEnvironment;
  readonly publishWorkspace: (workspace: WorkspaceSnapshot) => void;
  readonly publishSync: (sync: SyncState) => void;
};

type Pause =
  | { readonly kind: "offline"; readonly retryAfterMs: number | null }
  | { readonly kind: "unauthenticated" }
  | {
      readonly kind: "error";
      readonly cause: SyncErrorCause;
      readonly retryAfterMs: number;
    };

type SyncDepth = "send" | "sendAndRead";

/** What a step of the sync reports: go on, or stop with this failure. */
type StepResult = RequestFailure | null;

type PlanListRecord = NonNullable<AccountRecord["planList"]>;

type FreshReads = {
  readonly planList: PlanListRecord | null;
  readonly plans: readonly PlanRecord[];
};

const FOCUS_SYNC_INTERVAL_MS = 15_000;
const MISMATCHES_BEFORE_PAUSE = 5;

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
  let pause: Pause | null = null;
  let pausedAt: number | null = null;
  let failures = 0;
  let cancelRetry: Cancel | null = null;
  let lastRejection: Rollback | null = null;
  let running = false;
  let requested: SyncDepth | null = null;
  let stopped = false;
  let loaded = false;
  let wentOfflineMidSync = false;
  let subscriptions: readonly Cancel[] = [];
  let storage: Promise<unknown> = Promise.resolve();

  const publishSync = (): void => {
    const contents = optimisticContents(replica);
    const conflicts = replica.conflicts.map((conflict) =>
      describeConflict(conflict, contents),
    );
    const blocked = pause?.kind ?? null;
    dependencies.publishSync({
      ...INITIAL_SYNC_STATE,
      status:
        blocked ??
        (conflicts.length > 0 ? "conflict" : running ? "syncing" : "idle"),
      errorCause: pause?.kind === "error" ? pause.cause : null,
      isActive: running,
      pendingCount: replica.outbox.length,
      lastSyncedAt: replica.account?.lastSyncedAtMs ?? null,
      retryAfterMs:
        pause === null || pause.kind === "unauthenticated"
          ? null
          : pause.retryAfterMs,
      pausedAt,
      lastRejection,
      conflicts,
      isWorkspaceKnown: (replica.account?.planList ?? null) !== null,
    });
  };

  const adopt = (next: Replica): void => {
    replica = next;
    const { plans, tables } = optimisticContents(replica);
    dependencies.publishWorkspace(
      workspaceFromPlans(plans, new Map(Object.entries(tables))),
    );
    publishSync();
  };

  /** One storage call at a time, so an older read never replaces a newer one. */
  const withStorage = (run: () => Promise<Replica>): Promise<void> => {
    const result = storage.then(async () => {
      if (!stopped) {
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

  const clearRetry = (): void => {
    cancelRetry?.();
    cancelRetry = null;
  };

  const pauseWith = (next: Pause): void => {
    clearRetry();
    pause = next;
    pausedAt = environment.now();
    if (next.kind !== "unauthenticated" && next.retryAfterMs !== null) {
      cancelRetry = environment.setTimer(next.retryAfterMs, () => {
        requestSync("sendAndRead");
      });
    }
  };

  const pauseAfter = (failure: RequestFailure): void => {
    failures += 1;
    const backoffMs = backoffDelayMs(failures, environment.random());
    pauseWith(
      match(failure)
        .returnType<Pause>()
        .with({ kind: "unreachable" }, () => ({
          kind: "offline",
          retryAfterMs: backoffMs,
        }))
        .with({ kind: "unauthenticated" }, () => ({ kind: "unauthenticated" }))
        .with({ kind: "rateLimited" }, ({ retryAfterMs }) => ({
          kind: "error",
          cause: "rateLimited",
          retryAfterMs,
        }))
        .with({ kind: "serverError" }, ({ retryAfterMs }) => ({
          kind: "error",
          cause: "server",
          retryAfterMs: Math.max(retryAfterMs ?? 0, backoffMs),
        }))
        .with({ kind: "refused" }, { kind: "unexpectedReply" }, () => ({
          kind: "error",
          cause: "refused",
          retryAfterMs: backoffMs,
        }))
        .exhaustive(),
    );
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
      } else if (
        outcome.kind !== "unmodified" &&
        !(outcome.kind === "refused" && "planNotFound" in outcome.error)
      ) {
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
      return null;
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

  const send = ({
    change,
    idempotencyKey,
  }: OutboxEntry): Promise<WriteOutcome> =>
    change.scope === "plans"
      ? client.writePlanCommand(change.command, {
          idempotencyKey,
          version: replica.account?.planList?.version ?? 0,
        })
      : client.writeBacklogCommand(change.plan, change.command, {
          idempotencyKey,
          version: replica.plans[change.plan]?.version ?? 0,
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

  const isUnsendable = (failure: RequestFailure): boolean =>
    failure.kind === "refused" &&
    ("planNotFound" in failure.error ||
      "malformedRequest" in failure.error ||
      "uri" in failure.error ||
      "payloadTooLarge" in failure.error);

  const failOrRollBack = async (
    entry: OutboxEntry,
    failure: RequestFailure,
  ): Promise<StepResult> => {
    if (failure.kind !== "refused" || !isUnsendable(failure)) {
      return failure;
    }
    await rollBack(entry, refusalReason(failure.error));
    return null;
  };

  const sendOutbox = async (): Promise<StepResult> => {
    let mismatches = 0;
    for (;;) {
      const [entry] = replica.outbox;
      if (entry === undefined || stopped) {
        return null;
      }
      const isPlanMissing =
        entry.change.scope === "plan" &&
        replica.plans[entry.change.plan] === undefined;
      if (isPlanMissing) {
        const failure = await refresh(entry, null);
        if (failure !== null) {
          const unresolved = await failOrRollBack(entry, failure);
          if (unresolved !== null) {
            return unresolved;
          }
        }
        continue;
      }
      const outcome = await send(entry);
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

  const syncOnce = async (depth: SyncDepth): Promise<StepResult> => {
    await withStorage(() => store.load());
    const failure =
      (await confirmAccount()) ??
      (await sendOutbox()) ??
      (depth === "sendAndRead" || (replica.account?.planList ?? null) === null
        ? ((await readWorkspace(null)) ?? (await sendOutbox()))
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

  const runRequested = async (): Promise<void> => {
    while (requested !== null && !stopped) {
      const depth: SyncDepth = pause === null ? requested : "sendAndRead";
      requested = null;
      const failure = await syncOnce(depth);
      if (failure === null) {
        failures = 0;
        pause = null;
        pausedAt = null;
        clearRetry();
      } else {
        requested = null;
        pauseAfter(failure);
      }
    }
  };

  const requestSync = (depth: SyncDepth): void => {
    if (stopped || !loaded) {
      return;
    }
    requested = requested === "sendAndRead" ? requested : depth;
    if (running) {
      return;
    }
    running = true;
    wentOfflineMidSync = false;
    clearRetry();
    publishSync();
    environment
      .withSyncLock(runRequested)
      .catch((error: unknown) => {
        console.error("Sync stopped on a local failure", error);
        requested = null;
        failures += 1;
        pauseWith({
          kind: "error",
          cause: "storage",
          retryAfterMs: backoffDelayMs(failures, environment.random()),
        });
      })
      .finally(() => {
        running = false;
        if (wentOfflineMidSync && pause === null) {
          pauseWith({ kind: "offline", retryAfterMs: null });
        }
        if (!stopped) {
          publishSync();
          if (requested !== null) {
            requestSync(requested);
          }
        }
      });
  };

  const isRateLimited = (): boolean =>
    pause?.kind === "error" && pause.cause === "rateLimited";

  const requestUnlessRateLimited = (): void => {
    if (!isRateLimited()) {
      requestSync("sendAndRead");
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

  const sendUnlessPaused = (): void => {
    if (pause === null && replica.outbox.length > 0) {
      requestSync("send");
    }
  };

  const listen = (): readonly Cancel[] => [
    environment.onChangeElsewhere(() => {
      withStorage(() => store.load()).then(sendUnlessPaused, reportStorage);
    }),
    environment.onOnline(requestUnlessRateLimited),
    environment.onOffline(() => {
      wentOfflineMidSync = running;
      pauseWith({ kind: "offline", retryAfterMs: null });
      publishSync();
    }),
    environment.onFocus(() => {
      if (running) {
        return;
      }
      const lastSyncedAt = replica.account?.lastSyncedAtMs ?? 0;
      const isStale = environment.now() - lastSyncedAt > FOCUS_SYNC_INTERVAL_MS;
      if (pause?.kind === "unauthenticated" || (pause === null && isStale)) {
        requestSync("sendAndRead");
      }
    }),
  ];

  const reportStorage = (error: unknown): void => {
    console.error("The device's storage is unavailable", error);
    pauseWith({
      kind: "error",
      cause: "storage",
      retryAfterMs: backoffDelayMs(1, environment.random()),
    });
    publishSync();
  };

  const commitEdit = async (
    plan: (current: Replica) => readonly ReplicaChange[],
  ): Promise<void> => {
    try {
      await commit(plan);
    } catch (error) {
      reportStorage(error);
      return;
    }
    sendUnlessPaused();
  };

  return {
    start: async () => {
      subscriptions = listen();
      try {
        await withStorage(() => store.load());
      } catch (error) {
        loaded = true;
        reportStorage(error);
        return;
      }
      loaded = true;
      requestSync("sendAndRead");
    },
    enqueue: (change) =>
      commitEdit((current) => {
        const contents = optimisticContents(current);
        const result = applyChange(contents, change, environment.now());
        const isNoOp =
          result.kind === "applied" && hasSameRows(contents, result.contents);
        return current.account === null || isNoOp
          ? []
          : enqueueAll([change], current);
      }),
    retry: requestUnlessRateLimited,
    resolveConflict: (id, choice) =>
      commitEdit((current) => {
        const conflict = current.conflicts.find((other) => other.id === id);
        return conflict === undefined
          ? []
          : [
              { kind: "unpark", id },
              ...(choice === "mine"
                ? enqueueAll(conflict.changes, current)
                : []),
            ];
      }),
    dismissRejection: () => {
      lastRejection = null;
      publishSync();
    },
    stop: async () => {
      stopped = true;
      clearRetry();
      for (const unsubscribe of subscriptions) {
        unsubscribe();
      }
      await storage;
      await store.close();
    },
  };
}
