import { match } from "ts-pattern";
import type { BacklogMutation } from "../domain/backlog.ts";
import type { WireDateTime } from "../domain/datetime.ts";
import type { GoalState } from "../domain/goals.ts";
import {
  type CycleRemark,
  cycleNotesOf,
  lastRemarkIndex,
  replaceRemarkInList,
} from "../domain/review.ts";
import type { SchedulePlacement } from "../domain/schedule.ts";
import type { CycleInterval } from "../domain/tracks.ts";
import { cycleUri, goalUri, newId, planUri, trackUri } from "../ids.ts";
import {
  type CacheSnapshot,
  CacheStore,
  decodeBacklog,
  incarnationIdFromDatabaseName,
  listCacheDatabaseNames,
} from "../persist.ts";
import {
  type ClientConfig,
  type CreatePlanCommand,
  emptyPlans,
  hasConfirmedPlan,
  puntMutations,
  visiblePlans,
} from "../protocol/index.ts";
import {
  type BacklogCommand,
  emptyBacklog,
  overlayGoals,
  visibleBlocks,
  visibleDues,
  visibleNotes,
  visibleParents,
  visibleSchedule,
  visibleTracks,
} from "../sync/backlog.ts";
import {
  clearIncarnationPointer,
  readIncarnationPointer,
  writeIncarnationPointer,
} from "./incarnation-pointer.ts";
import {
  kickBacklog,
  kickPlans,
  loadedFor,
  persistAccount,
  pullBacklog,
  pullPlans,
} from "./session-sync.ts";
import type {
  Account,
  LoadedBacklog,
  Session,
  SessionSink,
} from "./session-types.ts";

export type {
  Account,
  LoadedBacklog,
  Session,
  SessionSink,
} from "./session-types.ts";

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
  if (loaded === null) {
    const first = session.plans.plans[0];
    if (first === undefined) return;
    await loadPlan(session, sink, first.plan);
    return;
  }
  await pullBacklog(session, sink, loaded, loaded.backlog.version);
}

export function enqueuePlanRename(
  session: Session,
  sink: SessionSink,
  plan: string,
  name: string,
): void {
  const trimmed = name.trim();
  if (trimmed.length === 0) return;
  session.plans = {
    version: session.plans.version,
    plans: session.plans.plans,
    pending: [
      ...session.plans.pending,
      {
        kind: "renamePlan",
        idempotencyKey: newId(),
        plan,
        name: trimmed,
      },
    ],
  };
  sink.changed();
  kickPlans(session, sink);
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
      notes: state.notes,
      pending: [],
    };
  }
  await persistAccount(session, sink, plan);
  if (session.disposed || session.loaded !== loaded) return;
  sink.changed();
  await pullBacklog(session, sink, loaded, loaded.backlog.version);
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
    idempotencyKey: newId(),
    mutation: {
      kind: "setGoal",
      goal,
      title,
      description,
    },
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
    idempotencyKey: newId(),
    mutation: {
      kind: "setGoal",
      goal,
      title,
      description,
    },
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
    idempotencyKey: newId(),
    mutation: {
      kind: "setState",
      goal,
      state,
    },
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
    idempotencyKey: newId(),
    mutation: {
      kind: "removeGoal",
      goal,
    },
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
    idempotencyKey: newId(),
    mutation: {
      kind: "addDependencyEdge",
      edge: { blocker, blocked },
    },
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
    idempotencyKey: newId(),
    mutation: {
      kind: "removeDependencyEdge",
      edge: { blocker, blocked },
    },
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
    idempotencyKey: newId(),
    mutation: {
      kind: "setParent",
      link: { child, parent },
    },
  });
}

export function unsetParent(
  session: Session,
  sink: SessionSink,
  plan: string,
  goal: string,
): void {
  enqueueBacklog(session, sink, plan, {
    idempotencyKey: newId(),
    mutation: {
      kind: "unsetParent",
      goal,
    },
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
    idempotencyKey: newId(),
    mutation: {
      kind: "addTrack",
      track,
      index,
    },
  });
  return track;
}

export function putTrack(
  session: Session,
  sink: SessionSink,
  plan: string,
  track: string,
  index: number,
): void {
  enqueueBacklog(session, sink, plan, {
    idempotencyKey: newId(),
    mutation: {
      kind: "addTrack",
      track,
      index,
    },
  });
}

export function removeTrack(
  session: Session,
  sink: SessionSink,
  plan: string,
  track: string,
): void {
  enqueueBacklog(session, sink, plan, {
    idempotencyKey: newId(),
    mutation: {
      kind: "removeTrack",
      track,
    },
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
    idempotencyKey: newId(),
    mutation: {
      kind: "moveTrack",
      track,
      index,
    },
  });
}

export function addCycle(
  session: Session,
  sink: SessionSink,
  plan: string,
  track: string,
  interval: CycleInterval,
): string {
  const cycle = cycleUri(plan, newId());
  enqueueBacklog(session, sink, plan, {
    idempotencyKey: newId(),
    mutation: {
      kind: "addCycle",
      track,
      cycle,
      interval,
    },
  });
  return cycle;
}

export function putCycle(
  session: Session,
  sink: SessionSink,
  plan: string,
  track: string,
  cycle: string,
  interval: CycleInterval,
): void {
  enqueueBacklog(session, sink, plan, {
    idempotencyKey: newId(),
    mutation: {
      kind: "addCycle",
      track,
      cycle,
      interval,
    },
  });
}

export function removeCycle(
  session: Session,
  sink: SessionSink,
  plan: string,
  cycle: string,
): void {
  enqueueBacklog(session, sink, plan, {
    idempotencyKey: newId(),
    mutation: {
      kind: "removeCycle",
      cycle,
    },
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
    idempotencyKey: newId(),
    mutation: {
      kind: "setCycleInterval",
      cycle,
      interval,
    },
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
    idempotencyKey: newId(),
    mutation: {
      kind: "moveCycle",
      cycle,
      track,
    },
  });
}

export function setSchedule(
  session: Session,
  sink: SessionSink,
  plan: string,
  placement: SchedulePlacement,
): void {
  enqueueBacklog(session, sink, plan, {
    idempotencyKey: newId(),
    mutation: {
      kind: "setSchedule",
      placement,
    },
  });
}

export function unsetSchedule(
  session: Session,
  sink: SessionSink,
  plan: string,
  goal: string,
): void {
  enqueueBacklog(session, sink, plan, {
    idempotencyKey: newId(),
    mutation: {
      kind: "unsetSchedule",
      goal,
    },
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
    idempotencyKey: newId(),
    mutation: {
      kind: "setDue",
      goal,
      due,
    },
  });
}

export function unsetDue(
  session: Session,
  sink: SessionSink,
  plan: string,
  goal: string,
): void {
  enqueueBacklog(session, sink, plan, {
    idempotencyKey: newId(),
    mutation: {
      kind: "unsetDue",
      goal,
    },
  });
}

export function setCycleOutcome(
  session: Session,
  sink: SessionSink,
  plan: string,
  cycle: string,
  outcome: string,
): void {
  enqueueBacklog(session, sink, plan, {
    idempotencyKey: newId(),
    mutation: {
      kind: "setCycleOutcome",
      cycle,
      outcome,
    },
  });
}

export function setGoalOutcome(
  session: Session,
  sink: SessionSink,
  plan: string,
  goal: string,
  outcome: string,
): void {
  enqueueBacklog(session, sink, plan, {
    idempotencyKey: newId(),
    mutation: {
      kind: "setGoalOutcome",
      goal,
      outcome,
    },
  });
}

export function appendCycleRemark(
  session: Session,
  sink: SessionSink,
  plan: string,
  cycle: string,
  remark: CycleRemark,
): void {
  enqueueBacklog(session, sink, plan, {
    idempotencyKey: newId(),
    mutation: {
      kind: "appendCycleRemark",
      cycle,
      remark,
    },
  });
}

export function removeCycleRemark(
  session: Session,
  sink: SessionSink,
  plan: string,
  cycle: string,
  remark: CycleRemark,
): void {
  enqueueBacklog(session, sink, plan, {
    idempotencyKey: newId(),
    mutation: {
      kind: "removeCycleRemark",
      cycle,
      remark,
    },
  });
}

export function replaceCycleRemark(
  session: Session,
  sink: SessionSink,
  plan: string,
  cycle: string,
  previous: CycleRemark,
  text: string,
): void {
  const loaded = loadedFor(session, plan);
  if (loaded === null) return;
  const remarks = cycleNotesOf(visibleNotes(loaded.backlog), cycle).remarks;
  const next = replaceRemarkInList({ remarks, previous, text });
  if (next === null) return;
  const index = lastRemarkIndex(remarks, previous);
  if (index < 0) return;
  const after = remarks.slice(index + 1);
  const replacement = next[index];
  if (replacement === undefined) return;
  const commands: BacklogMutation[] = [
    { kind: "removeCycleRemark", cycle, remark: previous },
  ];
  for (const remark of after) {
    commands.push({ kind: "removeCycleRemark", cycle, remark });
  }
  commands.push({
    kind: "appendCycleRemark",
    cycle,
    remark: replacement,
  });
  for (const remark of after) {
    commands.push({ kind: "appendCycleRemark", cycle, remark });
  }
  enqueueBulk(session, sink, plan, commands);
}

export function finishCycle(
  session: Session,
  sink: SessionSink,
  plan: string,
  cycle: string,
): void {
  enqueueBacklog(session, sink, plan, {
    idempotencyKey: newId(),
    mutation: {
      kind: "finishCycle",
      cycle,
    },
  });
}

export function unfinishCycle(
  session: Session,
  sink: SessionSink,
  plan: string,
  cycle: string,
): void {
  enqueueBacklog(session, sink, plan, {
    idempotencyKey: newId(),
    mutation: {
      kind: "unfinishCycle",
      cycle,
    },
  });
}

export function enqueueBulk(
  session: Session,
  sink: SessionSink,
  plan: string,
  commands: readonly BacklogMutation[],
): void {
  enqueueBacklog(session, sink, plan, {
    idempotencyKey: newId(),
    mutation: {
      kind: "bulk",
      commands,
    },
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
      notes: visibleNotes(empty),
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
      loaded.backlog.notes,
      loaded.backlog.pending,
    ),
    blocks: visibleBlocks(loaded.backlog),
    parents: visibleParents(loaded.backlog),
    tracks: visibleTracks(loaded.backlog),
    schedule: visibleSchedule(loaded.backlog),
    dues: visibleDues(loaded.backlog),
    notes: visibleNotes(loaded.backlog),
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
      notes: state.notes,
      pending: [],
    },
    goalsEditable: false,
  };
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
    notes: loaded.backlog.notes,
    pending: coalescePending(loaded.backlog.pending, command),
  };
  sink.changed();
  kickBacklog(session, sink);
}

function coalescePending(
  pending: readonly BacklogCommand[],
  command: BacklogCommand,
): readonly BacklogCommand[] {
  const inFlightHead = 1;
  if (pending.length <= inFlightHead) return [...pending, command];
  const tail = pending[pending.length - 1];
  if (tail === undefined) return [...pending, command];
  if (!sameOutcomeTarget(tail.mutation, command.mutation)) {
    return [...pending, command];
  }
  return [
    ...pending.slice(0, -1),
    { idempotencyKey: tail.idempotencyKey, mutation: command.mutation },
  ];
}

function sameOutcomeTarget(
  left: BacklogMutation,
  right: BacklogMutation,
): boolean {
  if (left.kind === "setCycleOutcome" && right.kind === "setCycleOutcome") {
    return left.cycle === right.cycle;
  }
  if (left.kind === "setGoalOutcome" && right.kind === "setGoalOutcome") {
    return left.goal === right.goal;
  }
  return false;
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
    loaded.backlog.notes,
    loaded.backlog.pending,
  ).get(goal);
}
