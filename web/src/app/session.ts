import { match } from "ts-pattern";
import type { GoalState } from "../domain/goals.ts";
import { goalUri, newId, planUri } from "../ids.ts";
import {
  type CacheSnapshot,
  CacheStore,
  decodeBacklog,
  deleteCacheDatabase,
  encodeBacklog,
  incarnationIdFromDatabaseName,
  listCacheDatabaseNames,
} from "../persist.ts";
import {
  type BacklogCommand,
  type BacklogSync,
  backlogRpc,
  backlogState,
  type ClientConfig,
  type CreatePlanCommand,
  createPlanRpc,
  decideBacklogPair,
  dropPendingHead,
  dropPlanHead,
  emptyBacklog,
  emptyPlans,
  type Failure,
  hasConfirmedPlan,
  overlayGoals,
  type PlanSync,
  plansState,
  queryBlocks,
  queryGoals,
  queryPlans,
  recordsFromWire,
  replaceBacklog,
  replacePlans,
  takeBacklog,
  takePlan,
  visibleBlocks,
  visiblePlans,
} from "../protocol/index.ts";
import { receipt } from "../receipt.ts";
import { messageFor } from "./messages.ts";

const mismatchLimit = 3;

export type Account = {
  readonly username: string;
  readonly timeZone: string;
};

export type SessionSink = {
  readonly changed: () => void;
  readonly notice: (text: string, tone: "error" | "info" | "clear") => void;
  readonly ended: (failure: Failure) => void;
};

export type LoadedBacklog = {
  readonly plan: string;
  backlog: BacklogSync;
  goalsEditable: boolean;
};

export type Session = {
  readonly account: Account;
  readonly cache: CacheStore;
  readonly config: ClientConfig;
  plans: PlanSync;
  loaded: LoadedBacklog | null;
  planRunning: boolean;
  backlogRunning: boolean;
  cacheOwned: boolean;
};

type SessionSeed =
  | { readonly kind: "empty" }
  | { readonly kind: "snapshot"; readonly snapshot: CacheSnapshot }
  | {
      readonly kind: "memory";
      readonly plans: PlanSync;
      readonly loaded: LoadedBacklog | null;
    };

export function openNewSession(
  config: ClientConfig,
  account: Account,
): Session {
  return buildSession(
    config,
    account,
    new CacheStore(config.serverName, account.username, newId()),
    { kind: "empty" },
  );
}

export async function openRestoredSession(
  config: ClientConfig,
  account: Account,
): Promise<{
  session: Session;
  rememberedPlan: string | null;
  cacheFailed: boolean;
}> {
  const names = await listCacheDatabaseNames(
    config.serverName,
    account.username,
  );
  let chosen: CacheStore | null = null;
  const extras: string[] = [];
  for (const name of names) {
    const incarnationId = incarnationIdFromDatabaseName(
      config.serverName,
      account.username,
      name,
    );
    if (incarnationId === null) {
      extras.push(name);
      continue;
    }
    if (chosen === null)
      chosen = new CacheStore(
        config.serverName,
        account.username,
        incarnationId,
      );
    else extras.push(name);
  }
  for (const name of extras) {
    try {
      await deleteCacheDatabase(name);
    } catch (error) {
      console.error(error);
    }
  }

  if (chosen === null) {
    return {
      session: openNewSession(config, account),
      rememberedPlan: null,
      cacheFailed: false,
    };
  }

  try {
    const snapshot = await chosen.load();
    if (snapshot === null) {
      return {
        session: buildSession(config, account, chosen, { kind: "empty" }),
        rememberedPlan: null,
        cacheFailed: false,
      };
    }
    return {
      session: buildSession(config, account, chosen, {
        kind: "snapshot",
        snapshot,
      }),
      rememberedPlan: snapshot.account.openPlan,
      cacheFailed: false,
    };
  } catch (error) {
    console.error(error);
    void chosen.clear().catch(() => undefined);
    return {
      session: openNewSession(config, account),
      rememberedPlan: null,
      cacheFailed: true,
    };
  }
}

export async function openReusingSession(
  config: ClientConfig,
  account: Account,
  previous: Session,
): Promise<{
  session: Session;
  rememberedPlan: string | null;
  cacheFailed: boolean;
}> {
  previous.cacheOwned = false;
  const cache = previous.cache;
  try {
    const snapshot = await cache.load();
    if (snapshot !== null) {
      return {
        session: buildSession(config, account, cache, {
          kind: "snapshot",
          snapshot,
        }),
        rememberedPlan: snapshot.account.openPlan,
        cacheFailed: false,
      };
    }
    return {
      session: buildSession(config, account, cache, {
        kind: "memory",
        plans: previous.plans,
        loaded: previous.loaded,
      }),
      rememberedPlan: previous.loaded === null ? null : previous.loaded.plan,
      cacheFailed: false,
    };
  } catch (error) {
    console.error(error);
    return {
      session: buildSession(config, account, cache, {
        kind: "memory",
        plans: previous.plans,
        loaded: previous.loaded,
      }),
      rememberedPlan: previous.loaded === null ? null : previous.loaded.plan,
      cacheFailed: true,
    };
  }
}

export function disposeSession(session: Session): Promise<void> {
  if (!session.cacheOwned) return Promise.resolve();
  session.cacheOwned = false;
  return session.cache.clear().catch(() => undefined);
}

export async function hydrateSession(
  session: Session,
  sink: SessionSink,
  rememberedPlan: string | null,
): Promise<string | null> {
  await persistAccount(session, sink, rememberedPlan);
  const listed = await pullPlans(session, sink, session.plans.version);
  if (!listed || rememberedPlan === null) return rememberedPlan;
  await loadPlan(session, sink, rememberedPlan);
  return rememberedPlan;
}

/** Enqueues a create; returns the new plan id. Caller selects that plan. */
export function createPlan(
  session: Session,
  sink: SessionSink,
  name: string,
): string {
  const command: CreatePlanCommand = {
    kind: "createPlan",
    idempotencyKey: newId(),
    plan: planUri(session.account.username, session.config.serverName, newId()),
    name,
    createdAt: new Date().toISOString(),
    effectiveTimeZone: session.account.timeZone,
  };
  session.loaded = {
    plan: command.plan,
    backlog: emptyBacklog(),
    goalsEditable: false,
  };
  session.plans = {
    version: session.plans.version,
    plans: session.plans.plans,
    pending: [...session.plans.pending, command],
  };
  void persistAccount(session, sink, command.plan);
  sink.changed();
  kickPlans(session, sink);
  return command.plan;
}

export async function loadPlan(
  session: Session,
  sink: SessionSink,
  plan: string,
): Promise<void> {
  session.loaded = {
    plan,
    backlog: emptyBacklog(),
    goalsEditable: false,
  };
  sink.changed();
  let stored: Awaited<ReturnType<CacheStore["loadBacklog"]>> = null;
  try {
    stored = await session.cache.loadBacklog(plan);
  } catch (error) {
    console.error(error);
    stored = null;
  }
  if (!loadedIs(session, plan)) return;
  if (stored === null) session.loaded.backlog = emptyBacklog();
  else {
    const state = decodeBacklog(stored);
    session.loaded.backlog = {
      version: state.version,
      goals: state.goals,
      blocks: state.blocks,
      pending: [],
    };
  }
  await persistAccount(session, sink, plan);
  sink.changed();
  await pullBacklog(session, sink, plan, session.loaded.backlog.version, false);
}

export function addGoal(
  session: Session,
  sink: SessionSink,
  plan: string,
  title: string,
  description: string,
): void {
  enqueueBacklog(session, sink, plan, {
    kind: "setGoal",
    idempotencyKey: newId(),
    goal: goalUri(plan, newId()),
    title,
    description,
  });
}

export function editGoal(
  session: Session,
  sink: SessionSink,
  plan: string,
  goal: string,
  title: string,
  description: string,
): void {
  const current = visibleGoal(session, plan, goal);
  if (current === undefined) return;
  if (current.title === title && current.description === description) return;
  enqueueBacklog(session, sink, plan, {
    kind: "setGoal",
    idempotencyKey: newId(),
    goal,
    title,
    description,
  });
}

export function setGoalState(
  session: Session,
  sink: SessionSink,
  plan: string,
  goal: string,
  state: GoalState,
): void {
  const current = visibleGoal(session, plan, goal);
  if (current === undefined || current.state === state) return;
  enqueueBacklog(session, sink, plan, {
    kind: "setState",
    idempotencyKey: newId(),
    goal,
    state,
  });
}

export function removeGoal(
  session: Session,
  sink: SessionSink,
  plan: string,
  goal: string,
): void {
  if (visibleGoal(session, plan, goal) === undefined) return;
  enqueueBacklog(session, sink, plan, {
    kind: "removeGoal",
    idempotencyKey: newId(),
    goal,
  });
}

export function addRequirement(
  session: Session,
  sink: SessionSink,
  plan: string,
  blocker: string,
  blocked: string,
): void {
  enqueueBacklog(session, sink, plan, {
    kind: "addDependencyEdge",
    idempotencyKey: newId(),
    edge: { blocker, blocked },
  });
}

export function removeRequirement(
  session: Session,
  sink: SessionSink,
  plan: string,
  blocker: string,
  blocked: string,
): void {
  enqueueBacklog(session, sink, plan, {
    kind: "removeDependencyEdge",
    idempotencyKey: newId(),
    edge: { blocker, blocked },
  });
}

export function paintedPlans(session: Session) {
  return visiblePlans(session.plans);
}

export function paintedGoals(session: Session, plan: string) {
  const loaded = session.loaded;
  if (loaded === null || loaded.plan !== plan)
    return {
      goals: new Map<string, never>(),
      blocks: visibleBlocks(emptyBacklog()),
    };
  return {
    goals: overlayGoals(
      loaded.backlog.goals,
      loaded.backlog.blocks,
      loaded.backlog.pending,
    ),
    blocks: visibleBlocks(loaded.backlog),
  };
}

function buildSession(
  config: ClientConfig,
  account: Account,
  cache: CacheStore,
  seed: SessionSeed,
): Session {
  const session: Session = {
    account,
    cache,
    config,
    plans: emptyPlans(),
    loaded: null,
    planRunning: false,
    backlogRunning: false,
    cacheOwned: true,
  };
  match(seed)
    .with({ kind: "empty" }, () => undefined)
    .with({ kind: "snapshot" }, ({ snapshot }) => {
      adoptSnapshot(session, snapshot);
    })
    .with({ kind: "memory" }, (memory) => {
      session.plans = memory.plans;
      session.loaded = memory.loaded;
    })
    .exhaustive();
  return session;
}

function adoptSnapshot(session: Session, snapshot: CacheSnapshot): void {
  session.plans = {
    version: snapshot.plans.version,
    plans: [...snapshot.plans.plans],
    pending: [],
  };
  const plan = snapshot.account.openPlan;
  if (plan === null) {
    session.loaded = null;
    return;
  }
  if (snapshot.backlog === null) {
    session.loaded = {
      plan,
      backlog: emptyBacklog(),
      goalsEditable: false,
    };
    return;
  }
  const state = decodeBacklog(snapshot.backlog);
  session.loaded = {
    plan,
    backlog: {
      version: state.version,
      goals: state.goals,
      blocks: state.blocks,
      pending: [],
    },
    goalsEditable: false,
  };
}

function loadedIs(session: Session, plan: string): boolean {
  return session.loaded !== null && session.loaded.plan === plan;
}

function enqueueBacklog(
  session: Session,
  sink: SessionSink,
  plan: string,
  command: BacklogCommand,
): void {
  const loaded = session.loaded;
  if (loaded === null || loaded.plan !== plan) return;
  if (!hasConfirmedPlan(session.plans, plan) || !loaded.goalsEditable) return;
  loaded.backlog = {
    version: loaded.backlog.version,
    goals: loaded.backlog.goals,
    blocks: loaded.backlog.blocks,
    pending: [...loaded.backlog.pending, command],
  };
  sink.changed();
  kickBacklog(session, sink);
}

function kickPlans(session: Session, sink: SessionSink): void {
  if (session.planRunning) return;
  session.planRunning = true;
  void runPlans(session, sink)
    .catch(() => {
      sink.notice("Something went wrong in this tab.", "error");
    })
    .finally(() => {
      session.planRunning = false;
      if (session.plans.pending.length > 0) kickPlans(session, sink);
    });
}

function kickBacklog(session: Session, sink: SessionSink): void {
  if (session.backlogRunning) return;
  session.backlogRunning = true;
  void runBacklog(session, sink)
    .catch(() => {
      sink.notice("Something went wrong in this tab.", "error");
    })
    .finally(() => {
      session.backlogRunning = false;
      const loaded = session.loaded;
      if (
        loaded !== null &&
        loaded.backlog.pending.length > 0 &&
        hasConfirmedPlan(session.plans, loaded.plan)
      )
        kickBacklog(session, sink);
    });
}

async function runPlans(session: Session, sink: SessionSink): Promise<void> {
  let mismatches = 0;
  while (session.plans.pending.length > 0) {
    const command = session.plans.pending[0];
    if (command === undefined) return;
    const hit = await createPlanRpc(session.config.apiOrigin, {
      plan: command.plan,
      name: command.name,
      idempotencyKey: command.idempotencyKey,
      version: session.plans.version,
    });
    if (session.plans.pending[0] !== command) return;
    const stop = await match(hit)
      .with({ kind: "ok" }, async ({ value }) => {
        const move = receipt(session.plans.version, value.version);
        if (move === "gap") {
          mismatches += 1;
          if (mismatches > mismatchLimit) {
            sink.notice(
              "The plan list changed repeatedly. The new plan is still waiting.",
              "error",
            );
            return true;
          }
          return !(await pullPlans(session, sink, null));
        }
        mismatches = 0;
        session.plans =
          move === "past"
            ? dropPlanHead(session.plans)
            : takePlan(session.plans, value.version);
        await persistPlans(session, sink);
        sink.changed();
        if (
          loadedIs(session, command.plan) &&
          hasConfirmedPlan(session.plans, command.plan) &&
          session.loaded !== null
        ) {
          await pullBacklog(
            session,
            sink,
            command.plan,
            session.loaded.backlog.version,
            false,
          );
        }
        return false;
      })
      .with(
        { kind: "failure", failure: { kind: "versionMismatch" } },
        async () => {
          mismatches += 1;
          if (mismatches > mismatchLimit) {
            sink.notice(
              "The plan list changed repeatedly. The new plan is still waiting.",
              "error",
            );
            return true;
          }
          return !(await pullPlans(session, sink, null));
        },
      )
      .with(
        { kind: "failure", failure: { kind: "refused" } },
        async ({ failure }) => {
          mismatches = 0;
          session.plans = dropPlanHead(session.plans);
          if (
            loadedIs(session, command.plan) &&
            !hasConfirmedPlan(session.plans, command.plan)
          ) {
            session.loaded = null;
            await persistAccount(session, sink, null);
          }
          sink.changed();
          sink.notice(messageFor(failure), "error");
          return false;
        },
      )
      .with({ kind: "failure" }, async ({ failure }) => {
        if (ended(failure)) sink.ended(failure);
        else sink.notice(messageFor(failure), "error");
        return true;
      })
      .exhaustive();
    if (stop) return;
  }
}

async function runBacklog(session: Session, sink: SessionSink): Promise<void> {
  let mismatches = 0;
  while (session.loaded !== null && session.loaded.backlog.pending.length > 0) {
    const loaded = session.loaded;
    const plan = loaded.plan;
    const command = loaded.backlog.pending[0];
    if (command === undefined) return;
    const version = loaded.backlog.version;
    const hit = await backlogRpc(
      session.config.apiOrigin,
      plan,
      command,
      version,
    );
    if (!loadedIs(session, plan) || session.loaded === null) return;
    if (session.loaded.backlog.pending[0] !== command) return;
    const backlog = session.loaded.backlog;
    const stop = await match(hit)
      .with({ kind: "ok" }, async ({ value }) => {
        const move = receipt(backlog.version, value.version);
        if (move === "gap") {
          mismatches += 1;
          if (mismatches > mismatchLimit) {
            sink.notice(
              "The plan changed repeatedly. The edit is still waiting.",
              "error",
            );
            return true;
          }
          return !(await pullBacklog(session, sink, plan, null, false));
        }
        mismatches = 0;
        if (!loadedIs(session, plan) || session.loaded === null) return true;
        session.loaded.backlog =
          move === "past"
            ? dropPendingHead(backlog)
            : takeBacklog(backlog, value.version);
        await persistBacklog(session, sink, plan);
        sink.changed();
        return false;
      })
      .with(
        { kind: "failure", failure: { kind: "versionMismatch" } },
        async () => {
          mismatches += 1;
          if (mismatches > mismatchLimit) {
            sink.notice(
              "The plan changed repeatedly. The edit is still waiting.",
              "error",
            );
            return true;
          }
          return !(await pullBacklog(session, sink, plan, null, false));
        },
      )
      .with(
        { kind: "failure", failure: { kind: "refused" } },
        ({ failure }) => {
          mismatches = 0;
          if (!loadedIs(session, plan) || session.loaded === null) return true;
          session.loaded.backlog = dropPendingHead(backlog);
          sink.changed();
          sink.notice(messageFor(failure), "error");
          return false;
        },
      )
      .with({ kind: "failure" }, async ({ failure }) => {
        if (ended(failure)) sink.ended(failure);
        else sink.notice(messageFor(failure), "error");
        return true;
      })
      .exhaustive();
    if (stop) return;
  }
}

async function pullPlans(
  session: Session,
  sink: SessionSink,
  version: number | null,
): Promise<boolean> {
  const result = await queryPlans(session.config.apiOrigin, version);
  return match(result)
    .with({ kind: "failure" }, async ({ failure }) => {
      if (ended(failure)) sink.ended(failure);
      else sink.notice(messageFor(failure), "error");
      return false;
    })
    .with({ kind: "ok" }, async ({ value: read }) => {
      const ok = match(read)
        .with({ kind: "unmodified" }, ({ version: confirmed }) => {
          if (confirmed !== session.plans.version) {
            sink.notice(
              "The server confirmed a plan list this tab does not have.",
              "error",
            );
            return false;
          }
          return true;
        })
        .with({ kind: "snapshot" }, ({ version: next, plans }) => {
          session.plans = replacePlans(session.plans, next, plans);
          return true;
        })
        .exhaustive();
      if (!ok) return false;
      await persistPlans(session, sink);
      sink.changed();
      return true;
    })
    .exhaustive();
}

async function pullBacklog(
  session: Session,
  sink: SessionSink,
  plan: string,
  version: number | null,
  retried: boolean,
): Promise<boolean> {
  const result = await queryGoals(session.config.apiOrigin, plan, version);
  if (!loadedIs(session, plan)) return false;
  return match(result)
    .with(
      { kind: "failure", failure: { kind: "planNotFound" } },
      async ({ failure }) => {
        session.loaded = null;
        await persistAccount(session, sink, null);
        sink.changed();
        sink.notice(messageFor(failure), "error");
        return false;
      },
    )
    .with({ kind: "failure" }, async ({ failure }) => {
      if (ended(failure)) sink.ended(failure);
      else sink.notice(messageFor(failure), "error");
      return false;
    })
    .with({ kind: "ok" }, async ({ value: goals }) => {
      if (!loadedIs(session, plan) || session.loaded === null) return false;
      const backlog = session.loaded.backlog;
      const blocks = await queryBlocks(session.config.apiOrigin, plan, version);
      if (!loadedIs(session, plan) || session.loaded === null) return false;
      if (blocks.kind === "failure") {
        if (ended(blocks.failure)) sink.ended(blocks.failure);
        else sink.notice(messageFor(blocks.failure), "error");
        return false;
      }
      const decision = decideBacklogPair({
        localVersion: backlog.version,
        goals,
        blocks: blocks.value,
      });
      return match(decision)
        .with({ kind: "keep" }, async () => {
          await persistBacklog(session, sink, plan);
          if (!loadedIs(session, plan) || session.loaded === null) return false;
          session.loaded.goalsEditable = true;
          sink.changed();
          return true;
        })
        .with({ kind: "replace" }, async (snapshot) => {
          if (!loadedIs(session, plan) || session.loaded === null) return false;
          session.loaded.backlog = replaceBacklog(
            backlog,
            snapshot.version,
            recordsFromWire(snapshot.goals),
            snapshot.blocks,
          );
          await persistBacklog(session, sink, plan);
          if (!loadedIs(session, plan) || session.loaded === null) return false;
          session.loaded.goalsEditable = true;
          sink.changed();
          return true;
        })
        .with({ kind: "retry" }, async () => {
          if (retried) {
            sink.notice(
              "The server confirmed a block list this tab does not have.",
              "error",
            );
            return false;
          }
          return pullBacklog(session, sink, plan, null, true);
        })
        .with({ kind: "fail" }, async ({ notice }) => {
          sink.notice(notice, "error");
          return false;
        })
        .exhaustive();
    })
    .exhaustive();
}

async function persistAccount(
  session: Session,
  sink: SessionSink,
  openPlan: string | null,
): Promise<void> {
  try {
    await session.cache.saveAccount({
      timeZone: session.account.timeZone,
      openPlan,
    });
  } catch {
    sink.notice("This browser could not store the session locally.", "error");
  }
}

async function persistPlans(
  session: Session,
  sink: SessionSink,
): Promise<void> {
  try {
    await session.cache.savePlans(plansState(session.plans));
  } catch {
    sink.notice("This browser could not store the plan list locally.", "error");
  }
}

async function persistBacklog(
  session: Session,
  sink: SessionSink,
  plan: string,
): Promise<void> {
  if (!loadedIs(session, plan) || session.loaded === null) return;
  try {
    await session.cache.saveBacklog(
      plan,
      encodeBacklog(backlogState(session.loaded.backlog)),
    );
  } catch {
    sink.notice("This browser could not store the plan locally.", "error");
  }
}

function visibleGoal(session: Session, plan: string, goal: string) {
  const loaded = session.loaded;
  if (loaded === null || loaded.plan !== plan) return undefined;
  return overlayGoals(
    loaded.backlog.goals,
    loaded.backlog.blocks,
    loaded.backlog.pending,
  ).get(goal);
}

function ended(failure: Failure): boolean {
  return failure.kind === "sessionExpired" || failure.kind === "unauthorized";
}
