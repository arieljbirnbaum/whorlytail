import { match } from "ts-pattern";
import { encodeBacklog } from "../persist.ts";
import {
  backlogRpc,
  createPlanRpc,
  decideBacklogPair,
  dropPlanHead,
  type Failure,
  hasConfirmedPlan,
  plansState,
  queryBlocks,
  queryDues,
  queryGoals,
  queryParents,
  queryPlans,
  querySchedule,
  queryTracks,
  recordsFromWire,
  replacePlans,
  takePlan,
} from "../protocol/index.ts";
import { receipt } from "../receipt.ts";
import {
  backlogState,
  dropPendingHead,
  mutationFromCommand,
  replaceBacklog,
  takeBacklog,
} from "../sync/backlog.ts";
import { messageFor } from "./messages.ts";
import type { LoadedBacklog, Session, SessionSink } from "./session-types.ts";

const mismatchLimit = 3;

export function loadedFor(
  session: Session,
  plan: string,
): LoadedBacklog | null {
  const loaded = session.loaded;
  if (loaded === null || loaded.plan !== plan) return null;
  return loaded;
}

export function kickPlans(session: Session, sink: SessionSink): void {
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

export function kickBacklog(session: Session, sink: SessionSink): void {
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
      {
        idempotencyKey: command.idempotencyKey,
        mutation: mutationFromCommand(command),
      },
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

export async function pullPlans(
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

export async function pullBacklog(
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

export async function persistAccount(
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

function ended(failure: Failure): boolean {
  return failure.kind === "sessionExpired" || failure.kind === "unauthorized";
}
