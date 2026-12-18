import { match } from "ts-pattern";
import type { BacklogMutation } from "../domain/backlog.ts";
import type { WireDateTime } from "../domain/datetime.ts";
import type { GoalState } from "../domain/goals.ts";
import type { SchedulePlacement } from "../domain/schedule.ts";
import type { CycleInterval } from "../domain/tracks.ts";
import { cycleUri, goalUri, newId, planUri, trackUri } from "../ids.ts";
import {
  type CacheSnapshot,
  CacheStore,
  decodeBacklog,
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
  puntMutations,
  queryBlocks,
  queryDues,
  queryGoals,
  queryParents,
  queryPlans,
  querySchedule,
  queryTracks,
  recordsFromWire,
  replaceBacklog,
  replacePlans,
  takeBacklog,
  takePlan,
  visibleBlocks,
  visibleDues,
  visibleParents,
  visiblePlans,
  visibleSchedule,
  visibleTracks,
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
  /** Server refused a pending backlog command — drop optimistic undo entries. */
  readonly backlogRefused: () => void;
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
  disposed: boolean;
};

type SessionSeed =
  | { readonly kind: "empty" }
  | { readonly kind: "snapshot"; readonly snapshot: CacheSnapshot };

export function openNewSession(
  config: ClientConfig,
  account: Account,
): Session {
  const cache = new CacheStore(config.serverName, account.username, newId());
  writeIncarnationPointer(
    config.serverName,
    account.username,
    cache.incarnationId,
  );
  return buildSession(config, account, cache, { kind: "empty" });
}

export async function openRestoredSession(
  config: ClientConfig,
  account: Account,
): Promise<{ session: Session; cacheFailed: boolean }> {
  let names: readonly string[];
  try {
    names = await listCacheDatabaseNames(config.serverName, account.username);
  } catch (error) {
    console.error(error);
    return {
      session: openNewSession(config, account),
      cacheFailed: true,
    };
  }

  const preferredId = readIncarnationPointer(
    config.serverName,
    account.username,
  );
  let chosen: CacheStore | null = null;
  let fallback: CacheStore | null = null;
  for (const name of names) {
    const incarnationId = incarnationIdFromDatabaseName(
      config.serverName,
      account.username,
      name,
    );
    if (incarnationId === null) continue;
    const store = new CacheStore(
      config.serverName,
      account.username,
      incarnationId,
    );
    if (preferredId !== null && incarnationId === preferredId) chosen = store;
    else if (fallback === null) fallback = store;
  }
  if (chosen === null) chosen = fallback;

  if (chosen === null) {
    return {
      session: openNewSession(config, account),
      cacheFailed: false,
    };
  }

  writeIncarnationPointer(
    config.serverName,
    account.username,
    chosen.incarnationId,
  );

  try {
    const snapshot = await chosen.load();
    if (snapshot === null) {
      return {
        session: buildSession(config, account, chosen, { kind: "empty" }),
        cacheFailed: false,
      };
    }
    return {
      session: buildSession(config, account, chosen, {
        kind: "snapshot",
        snapshot,
      }),
      cacheFailed: false,
    };
  } catch (error) {
    console.error(error);
    void chosen.clear().catch((clearError) => {
      console.error(clearError);
    });
    return {
      session: openNewSession(config, account),
      cacheFailed: true,
    };
  }
}

export async function disposeSession(session: Session): Promise<void> {
  session.disposed = true;
  if (!session.cacheOwned) return;
  session.cacheOwned = false;
  const pointer = readIncarnationPointer(
    session.config.serverName,
    session.account.username,
  );
  if (pointer === session.cache.incarnationId)
    clearIncarnationPointer(
      session.config.serverName,
      session.account.username,
    );
  await session.cache.clear();
}

export async function hydrateSession(
  session: Session,
  sink: SessionSink,
): Promise<void> {
  if (session.disposed) return;
  const initial = session.loaded;
  await persistAccount(session, sink, initial === null ? null : initial.plan);
  if (session.disposed) return;
  const listed = await pullPlans(session, sink, session.plans.version);
  if (session.disposed || !listed) return;
  const loaded = session.loaded;
  if (loaded === null) return;
  await pullBacklog(session, sink, loaded, loaded.backlog.version, false);
}

export function enqueuePlanCreation(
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
  if (session.disposed) return;
  const loaded: LoadedBacklog = {
    plan,
    backlog: emptyBacklog(),
    goalsEditable: false,
  };
  session.loaded = loaded;
  sink.changed();
  let stored: Awaited<ReturnType<CacheStore["loadBacklog"]>> = null;
  try {
    stored = await session.cache.loadBacklog(plan);
  } catch (error) {
    console.error(error);
    stored = null;
  }
  if (session.disposed || session.loaded !== loaded) return;
  if (stored === null) loaded.backlog = emptyBacklog();
  else {
    const state = decodeBacklog(stored);
    loaded.backlog = {
      version: state.version,
      goals: state.goals,
      blocks: state.blocks,
      parents: state.parents,
      tracks: state.tracks,
      schedule: state.schedule,
      dues: state.dues,
      pending: [],
    };
  }
  await persistAccount(session, sink, plan);
  if (session.disposed || session.loaded !== loaded) return;
  sink.changed();
  await pullBacklog(session, sink, loaded, loaded.backlog.version, false);
}

export function addGoal(
  session: Session,
  sink: SessionSink,
  plan: string,
  title: string,
  description: string,
): string {
  const goal = goalUri(plan, newId());
  enqueueBacklog(session, sink, plan, {
    kind: "setGoal",
    idempotencyKey: newId(),
    goal,
    title,
    description,
  });
  return goal;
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
  putGoal(session, sink, plan, goal, title, description);
}

/** Upsert goal fields for a known id (undo restore / same-id rewrite). */
export function putGoal(
  session: Session,
  sink: SessionSink,
  plan: string,
  goal: string,
  title: string,
  description: string,
): void {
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

export function setParent(
  session: Session,
  sink: SessionSink,
  plan: string,
  child: string,
  parent: string,
): void {
  enqueueBacklog(session, sink, plan, {
    kind: "setParent",
    idempotencyKey: newId(),
    link: { child, parent },
  });
}

export function unsetParent(
  session: Session,
  sink: SessionSink,
  plan: string,
  goal: string,
): void {
  enqueueBacklog(session, sink, plan, {
    kind: "unsetParent",
    idempotencyKey: newId(),
    goal,
  });
}

export function addTrack(
  session: Session,
  sink: SessionSink,
  plan: string,
  index: number,
): string | null {
  const loaded = loadedFor(session, plan);
  if (loaded === null) return null;
  if (!hasConfirmedPlan(session.plans, plan) || !loaded.goalsEditable)
    return null;
  const track = trackUri(plan, newId());
  enqueueBacklog(session, sink, plan, {
    kind: "addTrack",
    idempotencyKey: newId(),
    track,
    index,
  });
  return track;
}

export function removeTrack(
  session: Session,
  sink: SessionSink,
  plan: string,
  track: string,
): void {
  enqueueBacklog(session, sink, plan, {
    kind: "removeTrack",
    idempotencyKey: newId(),
    track,
  });
}

export function moveTrack(
  session: Session,
  sink: SessionSink,
  plan: string,
  track: string,
  index: number,
): void {
  enqueueBacklog(session, sink, plan, {
    kind: "moveTrack",
    idempotencyKey: newId(),
    track,
    index,
  });
}

export function addCycle(
  session: Session,
  sink: SessionSink,
  plan: string,
  track: string,
  interval: CycleInterval,
): void {
  enqueueBacklog(session, sink, plan, {
    kind: "addCycle",
    idempotencyKey: newId(),
    track,
    cycle: cycleUri(plan, newId()),
    interval,
  });
}

export function removeCycle(
  session: Session,
  sink: SessionSink,
  plan: string,
  cycle: string,
): void {
  enqueueBacklog(session, sink, plan, {
    kind: "removeCycle",
    idempotencyKey: newId(),
    cycle,
  });
}

export function setCycleInterval(
  session: Session,
  sink: SessionSink,
  plan: string,
  cycle: string,
  interval: CycleInterval,
): void {
  enqueueBacklog(session, sink, plan, {
    kind: "setCycleInterval",
    idempotencyKey: newId(),
    cycle,
    interval,
  });
}

export function moveCycle(
  session: Session,
  sink: SessionSink,
  plan: string,
  cycle: string,
  track: string,
): void {
  enqueueBacklog(session, sink, plan, {
    kind: "moveCycle",
    idempotencyKey: newId(),
    cycle,
    track,
  });
}

export function setSchedule(
  session: Session,
  sink: SessionSink,
  plan: string,
  placement: SchedulePlacement,
): void {
  enqueueBacklog(session, sink, plan, {
    kind: "setSchedule",
    idempotencyKey: newId(),
    placement,
  });
}

export function unsetSchedule(
  session: Session,
  sink: SessionSink,
  plan: string,
  goal: string,
): void {
  enqueueBacklog(session, sink, plan, {
    kind: "unsetSchedule",
    idempotencyKey: newId(),
    goal,
  });
}

export function setDue(
  session: Session,
  sink: SessionSink,
  plan: string,
  goal: string,
  due: WireDateTime,
): void {
  enqueueBacklog(session, sink, plan, {
    kind: "setDue",
    idempotencyKey: newId(),
    goal,
    due,
  });
}

export function unsetDue(
  session: Session,
  sink: SessionSink,
  plan: string,
  goal: string,
): void {
  enqueueBacklog(session, sink, plan, {
    kind: "unsetDue",
    idempotencyKey: newId(),
    goal,
  });
}

export function enqueueBulk(
  session: Session,
  sink: SessionSink,
  plan: string,
  commands: readonly BacklogMutation[],
): void {
  enqueueBacklog(session, sink, plan, {
    kind: "bulk",
    idempotencyKey: newId(),
    commands,
  });
}

export function puntGoal(
  session: Session,
  sink: SessionSink,
  plan: string,
  input: {
    readonly deferredTitle: string;
    readonly deferredDescription: string;
    readonly link: {
      readonly kind: "dependency";
      readonly blocker: string;
    } | null;
    readonly cycle: string | null;
    readonly due: WireDateTime | null;
    readonly cancelGoal: string;
  },
): string {
  const deferredGoal = goalUri(plan, newId());
  const placement =
    input.cycle === null ? null : { goal: deferredGoal, cycle: input.cycle };
  const link =
    input.link === null
      ? null
      : {
          kind: "dependency" as const,
          edge: { blocker: input.link.blocker, blocked: deferredGoal },
        };
  enqueueBulk(
    session,
    sink,
    plan,
    puntMutations({
      deferredGoal,
      deferredTitle: input.deferredTitle,
      deferredDescription: input.deferredDescription,
      link,
      placement,
      due: input.due,
      cancelGoal: input.cancelGoal,
    }),
  );
  return deferredGoal;
}

export function paintedPlans(session: Session) {
  return visiblePlans(session.plans);
}

export function paintedGoals(session: Session, plan: string) {
  const loaded = loadedFor(session, plan);
  if (loaded === null) {
    const empty = emptyBacklog();
    return {
      goals: new Map<string, never>(),
      blocks: visibleBlocks(empty),
      parents: visibleParents(empty),
      tracks: visibleTracks(empty),
      schedule: visibleSchedule(empty),
      dues: visibleDues(empty),
    };
  }
  return {
    goals: overlayGoals(
      loaded.backlog.goals,
      loaded.backlog.blocks,
      loaded.backlog.parents,
      loaded.backlog.tracks,
      loaded.backlog.schedule,
      loaded.backlog.dues,
      loaded.backlog.pending,
    ),
    blocks: visibleBlocks(loaded.backlog),
    parents: visibleParents(loaded.backlog),
    tracks: visibleTracks(loaded.backlog),
    schedule: visibleSchedule(loaded.backlog),
    dues: visibleDues(loaded.backlog),
  };
}

export function selectedPlan(session: Session): string | null {
  return session.loaded === null ? null : session.loaded.plan;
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
    disposed: false,
  };
  match(seed)
    .with({ kind: "empty" }, () => undefined)
    .with({ kind: "snapshot" }, ({ snapshot }) => {
      adoptSnapshot(session, snapshot);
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
      parents: state.parents,
      tracks: state.tracks,
      schedule: state.schedule,
      dues: state.dues,
      pending: [],
    },
    goalsEditable: false,
  };
}

function loadedFor(session: Session, plan: string): LoadedBacklog | null {
  const loaded = session.loaded;
  if (loaded === null || loaded.plan !== plan) return null;
  return loaded;
}

function enqueueBacklog(
  session: Session,
  sink: SessionSink,
  plan: string,
  command: BacklogCommand,
): void {
  if (session.disposed) return;
  const loaded = loadedFor(session, plan);
  if (loaded === null) return;
  if (!hasConfirmedPlan(session.plans, plan) || !loaded.goalsEditable) return;
  loaded.backlog = {
    version: loaded.backlog.version,
    goals: loaded.backlog.goals,
    blocks: loaded.backlog.blocks,
    parents: loaded.backlog.parents,
    tracks: loaded.backlog.tracks,
    schedule: loaded.backlog.schedule,
    dues: loaded.backlog.dues,
    pending: [...loaded.backlog.pending, command],
  };
  sink.changed();
  kickBacklog(session, sink);
}

function kickPlans(session: Session, sink: SessionSink): void {
  if (session.disposed || session.planRunning) return;
  session.planRunning = true;
  void runPlans(session, sink)
    .catch(() => {
      if (!session.disposed)
        sink.notice("Something went wrong in this tab.", "error");
    })
    .finally(() => {
      session.planRunning = false;
      if (!session.disposed && session.plans.pending.length > 0)
        kickPlans(session, sink);
    });
}

function kickBacklog(session: Session, sink: SessionSink): void {
  if (session.disposed || session.backlogRunning) return;
  session.backlogRunning = true;
  void runBacklog(session, sink)
    .catch(() => {
      if (!session.disposed)
        sink.notice("Something went wrong in this tab.", "error");
    })
    .finally(() => {
      session.backlogRunning = false;
      const loaded = session.loaded;
      if (
        !session.disposed &&
        loaded !== null &&
        loaded.backlog.pending.length > 0 &&
        hasConfirmedPlan(session.plans, loaded.plan)
      )
        kickBacklog(session, sink);
    });
}

async function runPlans(session: Session, sink: SessionSink): Promise<void> {
  let mismatches = 0;
  while (!session.disposed && session.plans.pending.length > 0) {
    const command = session.plans.pending[0];
    if (command === undefined) return;
    const hit = await createPlanRpc(session.config.apiOrigin, {
      plan: command.plan,
      name: command.name,
      idempotencyKey: command.idempotencyKey,
      version: session.plans.version,
    });
    if (session.disposed || session.plans.pending[0] !== command) return;
    const stop = await match(hit)
      .with({ kind: "ok" }, async ({ value }) => {
        if (session.disposed) return true;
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
        if (session.disposed) return true;
        sink.changed();
        const loaded = loadedFor(session, command.plan);
        if (loaded !== null && hasConfirmedPlan(session.plans, command.plan)) {
          await pullBacklog(
            session,
            sink,
            loaded,
            loaded.backlog.version,
            false,
          );
        }
        return false;
      })
      .with(
        { kind: "failure", failure: { kind: "versionMismatch" } },
        async () => {
          if (session.disposed) return true;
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
          if (session.disposed) return true;
          mismatches = 0;
          session.plans = dropPlanHead(session.plans);
          if (
            loadedFor(session, command.plan) !== null &&
            !hasConfirmedPlan(session.plans, command.plan)
          ) {
            session.loaded = null;
            await persistAccount(session, sink, null);
          }
          if (session.disposed) return true;
          sink.changed();
          sink.notice(messageFor(failure), "error");
          return false;
        },
      )
      .with({ kind: "failure" }, async ({ failure }) => {
        if (session.disposed) return true;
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
  while (
    !session.disposed &&
    session.loaded !== null &&
    session.loaded.backlog.pending.length > 0
  ) {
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
    if (session.disposed || session.loaded !== loaded) return;
    if (loaded.backlog.pending[0] !== command) return;
    const backlog = loaded.backlog;
    const stop = await match(hit)
      .with({ kind: "ok" }, async ({ value }) => {
        if (session.disposed || session.loaded !== loaded) return true;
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
          return !(await pullBacklog(session, sink, loaded, null, false));
        }
        mismatches = 0;
        if (session.disposed || session.loaded !== loaded) return true;
        loaded.backlog =
          move === "past"
            ? dropPendingHead(backlog)
            : takeBacklog(backlog, value.version);
        await persistBacklog(session, sink, loaded);
        if (session.disposed || session.loaded !== loaded) return true;
        sink.changed();
        return false;
      })
      .with(
        { kind: "failure", failure: { kind: "versionMismatch" } },
        async () => {
          if (session.disposed || session.loaded !== loaded) return true;
          mismatches += 1;
          if (mismatches > mismatchLimit) {
            sink.notice(
              "The plan changed repeatedly. The edit is still waiting.",
              "error",
            );
            return true;
          }
          return !(await pullBacklog(session, sink, loaded, null, false));
        },
      )
      .with(
        { kind: "failure", failure: { kind: "refused" } },
        ({ failure }) => {
          if (session.disposed || session.loaded !== loaded) return true;
          mismatches = 0;
          loaded.backlog = dropPendingHead(backlog);
          sink.changed();
          sink.backlogRefused();
          sink.notice(messageFor(failure), "error");
          return false;
        },
      )
      .with({ kind: "failure" }, async ({ failure }) => {
        if (session.disposed) return true;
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
  if (session.disposed) return false;
  const result = await queryPlans(session.config.apiOrigin, version);
  if (session.disposed) return false;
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
      if (session.disposed) return false;
      sink.changed();
      return true;
    })
    .exhaustive();
}

async function pullBacklog(
  session: Session,
  sink: SessionSink,
  loaded: LoadedBacklog,
  version: number | null,
  retried: boolean,
): Promise<boolean> {
  if (session.disposed || session.loaded !== loaded) return false;
  const plan = loaded.plan;
  const origin = session.config.apiOrigin;
  const [
    goalsResult,
    blocksResult,
    parentsResult,
    tracksResult,
    scheduleResult,
    duesResult,
  ] = await Promise.all([
    queryGoals(origin, plan, version),
    queryBlocks(origin, plan, version),
    queryParents(origin, plan, version),
    queryTracks(origin, plan, version),
    querySchedule(origin, plan, version),
    queryDues(origin, plan, version),
  ]);
  if (session.disposed || session.loaded !== loaded) return false;
  const slices = [
    goalsResult,
    blocksResult,
    parentsResult,
    tracksResult,
    scheduleResult,
    duesResult,
  ];
  for (const slice of slices) {
    if (slice.kind !== "failure") continue;
    if (slice.failure.kind === "planNotFound") {
      if (session.loaded === loaded) session.loaded = null;
      await persistAccount(session, sink, null);
      if (session.disposed) return false;
      sink.changed();
      sink.notice(messageFor(slice.failure), "error");
      return false;
    }
    if (ended(slice.failure)) sink.ended(slice.failure);
    else sink.notice(messageFor(slice.failure), "error");
    return false;
  }
  if (goalsResult.kind !== "ok") return false;
  if (blocksResult.kind !== "ok") return false;
  if (parentsResult.kind !== "ok") return false;
  if (tracksResult.kind !== "ok") return false;
  if (scheduleResult.kind !== "ok") return false;
  if (duesResult.kind !== "ok") return false;
  const backlog = loaded.backlog;
  const decision = decideBacklogPair({
    localVersion: backlog.version,
    goals: goalsResult.value,
    blocks: blocksResult.value,
    parents: parentsResult.value,
    tracks: tracksResult.value,
    schedule: scheduleResult.value,
    dues: duesResult.value,
  });
  return match(decision)
    .with({ kind: "keep" }, async () => {
      await persistBacklog(session, sink, loaded);
      if (session.disposed || session.loaded !== loaded) return false;
      loaded.goalsEditable = true;
      sink.changed();
      return true;
    })
    .with({ kind: "replace" }, async (snapshot) => {
      if (session.disposed || session.loaded !== loaded) return false;
      loaded.backlog = replaceBacklog(
        backlog,
        snapshot.version,
        recordsFromWire(snapshot.goals),
        snapshot.blocks,
        snapshot.parents,
        snapshot.tracks,
        snapshot.schedule,
        snapshot.dues,
      );
      await persistBacklog(session, sink, loaded);
      if (session.disposed || session.loaded !== loaded) return false;
      loaded.goalsEditable = true;
      sink.changed();
      return true;
    })
    .with({ kind: "retry" }, async () => {
      if (retried) {
        sink.notice(
          "The server confirmed a plan slice this tab does not have.",
          "error",
        );
        return false;
      }
      return pullBacklog(session, sink, loaded, null, true);
    })
    .with({ kind: "fail" }, async ({ notice }) => {
      sink.notice(notice, "error");
      return false;
    })
    .exhaustive();
}

async function persistAccount(
  session: Session,
  sink: SessionSink,
  openPlan: string | null,
): Promise<void> {
  if (session.disposed) return;
  try {
    await session.cache.saveAccount({
      timeZone: session.account.timeZone,
      openPlan,
    });
  } catch {
    if (!session.disposed)
      sink.notice("This browser could not store the session locally.", "error");
  }
}

async function persistPlans(
  session: Session,
  sink: SessionSink,
): Promise<void> {
  if (session.disposed) return;
  try {
    await session.cache.savePlans(plansState(session.plans));
  } catch {
    if (!session.disposed)
      sink.notice(
        "This browser could not store the plan list locally.",
        "error",
      );
  }
}

async function persistBacklog(
  session: Session,
  sink: SessionSink,
  loaded: LoadedBacklog,
): Promise<void> {
  if (session.disposed || session.loaded !== loaded) return;
  try {
    await session.cache.saveBacklog(
      loaded.plan,
      encodeBacklog(backlogState(loaded.backlog)),
    );
  } catch {
    if (!session.disposed)
      sink.notice("This browser could not store the plan locally.", "error");
  }
}

function visibleGoal(session: Session, plan: string, goal: string) {
  const loaded = loadedFor(session, plan);
  if (loaded === null) return undefined;
  return overlayGoals(
    loaded.backlog.goals,
    loaded.backlog.blocks,
    loaded.backlog.parents,
    loaded.backlog.tracks,
    loaded.backlog.schedule,
    loaded.backlog.dues,
    loaded.backlog.pending,
  ).get(goal);
}

function ended(failure: Failure): boolean {
  return failure.kind === "sessionExpired" || failure.kind === "unauthorized";
}

function incarnationPointerKey(serverName: string, username: string): string {
  return `whorlytail:incarnation:${serverName}:${username}`;
}

function readIncarnationPointer(
  serverName: string,
  username: string,
): string | null {
  try {
    return localStorage.getItem(incarnationPointerKey(serverName, username));
  } catch {
    return null;
  }
}

function writeIncarnationPointer(
  serverName: string,
  username: string,
  incarnationId: string,
): void {
  try {
    localStorage.setItem(
      incarnationPointerKey(serverName, username),
      incarnationId,
    );
  } catch (error) {
    console.error(error);
  }
}

function clearIncarnationPointer(serverName: string, username: string): void {
  try {
    localStorage.removeItem(incarnationPointerKey(serverName, username));
  } catch (error) {
    console.error(error);
  }
}
