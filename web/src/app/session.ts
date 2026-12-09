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

type SessionInit =
  | { readonly kind: "empty" }
  | { readonly kind: "snapshot"; readonly snapshot: CacheSnapshot }
  | {
      readonly kind: "memory";
      readonly plans: PlanSync;
      readonly openPlan: string | null;
      readonly backlog: BacklogSync | null;
      readonly goalsEditable: boolean;
    };

export class ClientSession {
  readonly account: Account;
  readonly cache: CacheStore;
  plans: PlanSync;
  openPlan: string | null;
  backlog: BacklogSync | null;
  goalsEditable: boolean;
  private readonly sink: SessionSink;
  private planRunning = false;
  private backlogRunning = false;
  private cacheOwned = true;

  private constructor(
    private readonly config: ClientConfig,
    sinkOf: (self: ClientSession) => SessionSink,
    account: Account,
    cache: CacheStore,
    init: SessionInit,
  ) {
    this.sink = sinkOf(this);
    this.account = account;
    this.cache = cache;
    this.plans = emptyPlans();
    this.openPlan = null;
    this.backlog = null;
    this.goalsEditable = false;
    match(init)
      .with({ kind: "empty" }, () => undefined)
      .with({ kind: "snapshot" }, ({ snapshot }) => {
        this.adoptSnapshot(snapshot);
      })
      .with({ kind: "memory" }, (memory) => {
        this.plans = memory.plans;
        this.openPlan = memory.openPlan;
        this.backlog = memory.backlog;
        this.goalsEditable = memory.goalsEditable;
      })
      .exhaustive();
  }

  static openNew(
    config: ClientConfig,
    sinkOf: (self: ClientSession) => SessionSink,
    account: Account,
  ): ClientSession {
    const cache = new CacheStore(config.serverName, account.username, newId());
    return new ClientSession(config, sinkOf, account, cache, {
      kind: "empty",
    });
  }

  static async openRestored(
    config: ClientConfig,
    sinkOf: (self: ClientSession) => SessionSink,
    account: Account,
  ): Promise<{ session: ClientSession; cacheFailed: boolean }> {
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
        session: ClientSession.openNew(config, sinkOf, account),
        cacheFailed: false,
      };
    }

    try {
      const snapshot = await chosen.load();
      if (snapshot === null) {
        return {
          session: new ClientSession(config, sinkOf, account, chosen, {
            kind: "empty",
          }),
          cacheFailed: false,
        };
      }
      return {
        session: new ClientSession(config, sinkOf, account, chosen, {
          kind: "snapshot",
          snapshot,
        }),
        cacheFailed: false,
      };
    } catch (error) {
      console.error(error);
      void chosen.clear().catch(() => undefined);
      return {
        session: ClientSession.openNew(config, sinkOf, account),
        cacheFailed: true,
      };
    }
  }

  static async openReusing(
    config: ClientConfig,
    sinkOf: (self: ClientSession) => SessionSink,
    account: Account,
    previous: ClientSession,
  ): Promise<{ session: ClientSession; cacheFailed: boolean }> {
    previous.cacheOwned = false;
    const cache = previous.cache;
    try {
      const snapshot = await cache.load();
      if (snapshot !== null) {
        return {
          session: new ClientSession(config, sinkOf, account, cache, {
            kind: "snapshot",
            snapshot,
          }),
          cacheFailed: false,
        };
      }
      return {
        session: new ClientSession(config, sinkOf, account, cache, {
          kind: "memory",
          plans: previous.plans,
          openPlan: previous.openPlan,
          backlog: previous.backlog,
          goalsEditable: previous.goalsEditable,
        }),
        cacheFailed: false,
      };
    } catch (error) {
      console.error(error);
      return {
        session: new ClientSession(config, sinkOf, account, cache, {
          kind: "memory",
          plans: previous.plans,
          openPlan: previous.openPlan,
          backlog: previous.backlog,
          goalsEditable: previous.goalsEditable,
        }),
        cacheFailed: true,
      };
    }
  }

  dispose(): Promise<void> {
    if (!this.cacheOwned) return Promise.resolve();
    this.cacheOwned = false;
    return this.cache.clear().catch(() => undefined);
  }

  async hydrate(): Promise<void> {
    await this.persistAccount();
    const listed = await this.pullPlans(this.plans.version);
    if (listed && this.openPlan !== null) {
      const version = this.backlog === null ? 0 : this.backlog.version;
      await this.pullBacklog(this.openPlan, version, false);
    }
  }

  createPlan(name: string): void {
    this.goalsEditable = false;
    const command: CreatePlanCommand = {
      kind: "createPlan",
      idempotencyKey: newId(),
      plan: planUri(this.account.username, this.config.serverName, newId()),
      name,
      createdAt: new Date().toISOString(),
      effectiveTimeZone: this.account.timeZone,
    };
    this.openPlan = command.plan;
    this.backlog = emptyBacklog();
    this.plans = {
      version: this.plans.version,
      plans: this.plans.plans,
      pending: [...this.plans.pending, command],
    };
    void this.persistAccount();
    this.sink.changed();
    this.kickPlans();
  }

  async open(plan: string): Promise<void> {
    this.openPlan = plan;
    this.goalsEditable = false;
    this.backlog = emptyBacklog();
    this.sink.changed();
    let stored: Awaited<ReturnType<CacheStore["loadBacklog"]>> = null;
    try {
      stored = await this.cache.loadBacklog(plan);
    } catch (error) {
      console.error(error);
      stored = null;
    }
    if (this.openPlan !== plan) return;
    if (stored === null) this.backlog = emptyBacklog();
    else {
      const state = decodeBacklog(stored);
      this.backlog = {
        version: state.version,
        goals: state.goals,
        blocks: state.blocks,
        pending: [],
      };
    }
    await this.persistAccount();
    this.sink.changed();
    await this.pullBacklog(plan, this.backlog.version, false);
  }

  addGoal(title: string, description: string): void {
    if (this.openPlan === null) return;
    this.enqueueBacklog({
      kind: "setGoal",
      idempotencyKey: newId(),
      goal: goalUri(this.openPlan, newId()),
      title,
      description,
    });
  }

  editGoal(goal: string, title: string, description: string): void {
    const current = this.visibleGoal(goal);
    if (current === undefined) return;
    if (current.title === title && current.description === description) return;
    this.enqueueBacklog({
      kind: "setGoal",
      idempotencyKey: newId(),
      goal,
      title,
      description,
    });
  }

  setGoalState(goal: string, state: GoalState): void {
    const current = this.visibleGoal(goal);
    if (current === undefined || current.state === state) return;
    this.enqueueBacklog({
      kind: "setState",
      idempotencyKey: newId(),
      goal,
      state,
    });
  }

  removeGoal(goal: string): void {
    if (this.visibleGoal(goal) === undefined) return;
    this.enqueueBacklog({ kind: "removeGoal", idempotencyKey: newId(), goal });
  }

  addRequirement(blocker: string, blocked: string): void {
    if (this.backlog === null || this.openPlan === null) return;
    if (!hasConfirmedPlan(this.plans, this.openPlan) || !this.goalsEditable)
      return;
    this.enqueueBacklog({
      kind: "addDependencyEdge",
      idempotencyKey: newId(),
      edge: { blocker, blocked },
    });
  }

  removeRequirement(blocker: string, blocked: string): void {
    if (this.backlog === null || this.openPlan === null) return;
    if (!hasConfirmedPlan(this.plans, this.openPlan) || !this.goalsEditable)
      return;
    this.enqueueBacklog({
      kind: "removeDependencyEdge",
      idempotencyKey: newId(),
      edge: { blocker, blocked },
    });
  }

  paintedPlans() {
    return visiblePlans(this.plans);
  }

  paintedGoals() {
    if (this.backlog === null)
      return {
        goals: new Map<string, never>(),
        blocks: visibleBlocks(emptyBacklog()),
      };
    return {
      goals: overlayGoals(
        this.backlog.goals,
        this.backlog.blocks,
        this.backlog.pending,
      ),
      blocks: visibleBlocks(this.backlog),
    };
  }

  private adoptSnapshot(snapshot: CacheSnapshot): void {
    this.goalsEditable = false;
    this.plans = {
      version: snapshot.plans.version,
      plans: [...snapshot.plans.plans],
      pending: [],
    };
    this.openPlan = snapshot.account.openPlan;
    if (this.openPlan === null || snapshot.backlog === null)
      this.backlog = this.openPlan === null ? null : emptyBacklog();
    else {
      const state = decodeBacklog(snapshot.backlog);
      this.backlog = {
        version: state.version,
        goals: state.goals,
        blocks: state.blocks,
        pending: [],
      };
    }
  }

  private enqueueBacklog(command: BacklogCommand): void {
    if (this.backlog === null || this.openPlan === null) return;
    if (!hasConfirmedPlan(this.plans, this.openPlan) || !this.goalsEditable)
      return;
    this.backlog = {
      version: this.backlog.version,
      goals: this.backlog.goals,
      blocks: this.backlog.blocks,
      pending: [...this.backlog.pending, command],
    };
    this.sink.changed();
    this.kickBacklog();
  }

  private kickPlans(): void {
    if (this.planRunning) return;
    this.planRunning = true;
    void this.runPlans()
      .catch(() => {
        this.sink.notice("Something went wrong in this tab.", "error");
      })
      .finally(() => {
        this.planRunning = false;
        if (this.plans.pending.length > 0) this.kickPlans();
      });
  }

  private kickBacklog(): void {
    if (this.backlogRunning) return;
    this.backlogRunning = true;
    void this.runBacklog()
      .catch(() => {
        this.sink.notice("Something went wrong in this tab.", "error");
      })
      .finally(() => {
        this.backlogRunning = false;
        if (
          this.backlog !== null &&
          this.backlog.pending.length > 0 &&
          this.openPlan !== null &&
          hasConfirmedPlan(this.plans, this.openPlan)
        )
          this.kickBacklog();
      });
  }

  private async runPlans(): Promise<void> {
    let mismatches = 0;
    while (this.plans.pending.length > 0) {
      const command = this.plans.pending[0];
      if (command === undefined) return;
      const hit = await createPlanRpc(this.config.apiOrigin, {
        plan: command.plan,
        name: command.name,
        idempotencyKey: command.idempotencyKey,
        version: this.plans.version,
      });
      if (this.plans.pending[0] !== command) return;
      const stop = await match(hit)
        .with({ kind: "ok" }, async ({ value }) => {
          const move = receipt(this.plans.version, value.version);
          if (move === "gap") {
            mismatches += 1;
            if (mismatches > mismatchLimit) {
              this.sink.notice(
                "The plan list changed repeatedly. The new plan is still waiting.",
                "error",
              );
              return true;
            }
            return !(await this.pullPlans(null));
          }
          mismatches = 0;
          this.plans =
            move === "past"
              ? dropPlanHead(this.plans)
              : takePlan(this.plans, value.version);
          await this.persistPlans();
          this.sink.changed();
          if (
            this.openPlan === command.plan &&
            hasConfirmedPlan(this.plans, command.plan)
          ) {
            if (this.backlog === null) this.backlog = emptyBacklog();
            await this.pullBacklog(command.plan, this.backlog.version, false);
          }
          return false;
        })
        .with(
          { kind: "failure", failure: { kind: "versionMismatch" } },
          async () => {
            mismatches += 1;
            if (mismatches > mismatchLimit) {
              this.sink.notice(
                "The plan list changed repeatedly. The new plan is still waiting.",
                "error",
              );
              return true;
            }
            return !(await this.pullPlans(null));
          },
        )
        .with(
          { kind: "failure", failure: { kind: "refused" } },
          async ({ failure }) => {
            mismatches = 0;
            this.plans = dropPlanHead(this.plans);
            if (
              this.openPlan === command.plan &&
              !hasConfirmedPlan(this.plans, command.plan)
            ) {
              this.openPlan = null;
              this.backlog = null;
              await this.persistAccount();
            }
            this.sink.changed();
            this.sink.notice(messageFor(failure), "error");
            return false;
          },
        )
        .with({ kind: "failure" }, async ({ failure }) => {
          if (ended(failure)) this.sink.ended(failure);
          else this.sink.notice(messageFor(failure), "error");
          return true;
        })
        .exhaustive();
      if (stop) return;
    }
  }

  private async runBacklog(): Promise<void> {
    let mismatches = 0;
    while (this.backlog !== null && this.backlog.pending.length > 0) {
      const plan = this.openPlan;
      const command = this.backlog.pending[0];
      if (plan === null || command === undefined || this.backlog === null)
        return;
      const version = this.backlog.version;
      const hit = await backlogRpc(
        this.config.apiOrigin,
        plan,
        command,
        version,
      );
      if (this.openPlan !== plan || this.backlog === null) return;
      if (this.backlog.pending[0] !== command) return;
      const backlog = this.backlog;
      const stop = await match(hit)
        .with({ kind: "ok" }, async ({ value }) => {
          const move = receipt(backlog.version, value.version);
          if (move === "gap") {
            mismatches += 1;
            if (mismatches > mismatchLimit) {
              this.sink.notice(
                "The plan changed repeatedly. The edit is still waiting.",
                "error",
              );
              return true;
            }
            return !(await this.pullBacklog(plan, null, false));
          }
          mismatches = 0;
          this.backlog =
            move === "past"
              ? dropPendingHead(backlog)
              : takeBacklog(backlog, value.version);
          await this.persistBacklog(plan);
          this.sink.changed();
          return false;
        })
        .with(
          { kind: "failure", failure: { kind: "versionMismatch" } },
          async () => {
            mismatches += 1;
            if (mismatches > mismatchLimit) {
              this.sink.notice(
                "The plan changed repeatedly. The edit is still waiting.",
                "error",
              );
              return true;
            }
            return !(await this.pullBacklog(plan, null, false));
          },
        )
        .with(
          { kind: "failure", failure: { kind: "refused" } },
          ({ failure }) => {
            mismatches = 0;
            this.backlog = dropPendingHead(backlog);
            this.sink.changed();
            this.sink.notice(messageFor(failure), "error");
            return false;
          },
        )
        .with({ kind: "failure" }, async ({ failure }) => {
          if (ended(failure)) this.sink.ended(failure);
          else this.sink.notice(messageFor(failure), "error");
          return true;
        })
        .exhaustive();
      if (stop) return;
    }
  }

  private async pullPlans(version: number | null): Promise<boolean> {
    const result = await queryPlans(this.config.apiOrigin, version);
    return match(result)
      .with({ kind: "failure" }, async ({ failure }) => {
        if (ended(failure)) this.sink.ended(failure);
        else this.sink.notice(messageFor(failure), "error");
        return false;
      })
      .with({ kind: "ok" }, async ({ value: read }) => {
        const ok = match(read)
          .with({ kind: "unmodified" }, ({ version: confirmed }) => {
            if (confirmed !== this.plans.version) {
              this.sink.notice(
                "The server confirmed a plan list this tab does not have.",
                "error",
              );
              return false;
            }
            return true;
          })
          .with({ kind: "snapshot" }, ({ version: next, plans }) => {
            this.plans = replacePlans(this.plans, next, plans);
            return true;
          })
          .exhaustive();
        if (!ok) return false;
        await this.persistPlans();
        this.sink.changed();
        return true;
      })
      .exhaustive();
  }

  private async pullBacklog(
    plan: string,
    version: number | null,
    retried: boolean,
  ): Promise<boolean> {
    const result = await queryGoals(this.config.apiOrigin, plan, version);
    if (this.openPlan !== plan) return false;
    return match(result)
      .with(
        { kind: "failure", failure: { kind: "planNotFound" } },
        async ({ failure }) => {
          this.openPlan = null;
          this.backlog = null;
          await this.persistAccount();
          this.sink.changed();
          this.sink.notice(messageFor(failure), "error");
          return false;
        },
      )
      .with({ kind: "failure" }, async ({ failure }) => {
        if (ended(failure)) this.sink.ended(failure);
        else this.sink.notice(messageFor(failure), "error");
        return false;
      })
      .with({ kind: "ok" }, async ({ value: goals }) => {
        const backlog = this.backlog ?? emptyBacklog();
        this.backlog = backlog;
        const blocks = await queryBlocks(this.config.apiOrigin, plan, version);
        if (this.openPlan !== plan) return false;
        if (blocks.kind === "failure") {
          if (ended(blocks.failure)) this.sink.ended(blocks.failure);
          else this.sink.notice(messageFor(blocks.failure), "error");
          return false;
        }
        const decision = decideBacklogPair({
          localVersion: backlog.version,
          goals,
          blocks: blocks.value,
        });
        return match(decision)
          .with({ kind: "keep" }, async () => {
            await this.persistBacklog(plan);
            if (this.openPlan !== plan) return false;
            this.goalsEditable = true;
            this.sink.changed();
            return true;
          })
          .with({ kind: "replace" }, async (snapshot) => {
            this.backlog = replaceBacklog(
              backlog,
              snapshot.version,
              recordsFromWire(snapshot.goals),
              snapshot.blocks,
            );
            await this.persistBacklog(plan);
            if (this.openPlan !== plan) return false;
            this.goalsEditable = true;
            this.sink.changed();
            return true;
          })
          .with({ kind: "retry" }, async () => {
            if (retried) {
              this.sink.notice(
                "The server confirmed a block list this tab does not have.",
                "error",
              );
              return false;
            }
            return this.pullBacklog(plan, null, true);
          })
          .with({ kind: "fail" }, async ({ notice }) => {
            this.sink.notice(notice, "error");
            return false;
          })
          .exhaustive();
      })
      .exhaustive();
  }

  private async persistAccount(): Promise<void> {
    try {
      await this.cache.saveAccount({
        timeZone: this.account.timeZone,
        openPlan: this.openPlan,
      });
    } catch {
      this.sink.notice(
        "This browser could not store the session locally.",
        "error",
      );
    }
  }

  private async persistPlans(): Promise<void> {
    try {
      await this.cache.savePlans(plansState(this.plans));
    } catch {
      this.sink.notice(
        "This browser could not store the plan list locally.",
        "error",
      );
    }
  }

  private async persistBacklog(plan: string): Promise<void> {
    if (this.backlog === null) return;
    try {
      await this.cache.saveBacklog(
        plan,
        encodeBacklog(backlogState(this.backlog)),
      );
    } catch {
      this.sink.notice(
        "This browser could not store the plan locally.",
        "error",
      );
    }
  }

  private visibleGoal(goal: string) {
    if (this.backlog === null) return undefined;
    return overlayGoals(
      this.backlog.goals,
      this.backlog.blocks,
      this.backlog.pending,
    ).get(goal);
  }
}

function ended(failure: Failure): boolean {
  return failure.kind === "sessionExpired" || failure.kind === "unauthorized";
}
