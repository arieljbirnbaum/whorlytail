import { match } from "ts-pattern";
import type { GoalState } from "../domain/goals.ts";
import { goalUri, newId, planUri } from "../ids.ts";
import {
  type CacheSnapshot,
  CacheStore,
  clearCachesForServer,
  decodeBacklog,
  encodeBacklog,
} from "../persist.ts";
import {
  type BacklogCommand,
  type BacklogSync,
  backlogRpc,
  backlogState,
  type ClientConfig,
  type CreatePlanCommand,
  changePasswordBody,
  createPlanRpc,
  dropPendingHead,
  dropPlanHead,
  emptyBacklog,
  emptyPlans,
  type Failure,
  hasConfirmedPlan,
  logInBody,
  logOutBody,
  overlayGoals,
  type PlanSync,
  plansState,
  postSessionRpc,
  queryBlocks,
  queryGoals,
  queryPlans,
  queryProfile,
  recordsFromWire,
  replaceBacklog,
  replacePlans,
  signUpBody,
  takeBacklog,
  takePlan,
  visibleBlocks,
  visiblePlans,
} from "../protocol/index.ts";
import { receipt } from "../receipt.ts";
import type { View } from "../view.ts";
import { messageFor } from "./messages.ts";

const mismatchLimit = 3;

interface Account {
  readonly username: string;
  readonly timeZone: string;
}

export class ClientApp {
  private cache: CacheStore | null = null;
  private generation = 0;
  private authBusy = false;
  private planRunning = false;
  private backlogRunning = false;
  private account: Account | null = null;
  private cachedUsername: string | null = null;
  private plans: PlanSync = emptyPlans();
  private openPlan: string | null = null;
  private backlog: BacklogSync | null = null;
  private goalsEditable = false;

  constructor(
    private readonly config: ClientConfig,
    private readonly view: View,
  ) {
    this.view.bind({
      logIn: (username, password) => {
        void this.logIn(username, password);
      },
      signUp: (input) => {
        void this.signUp(input);
      },
      logOut: () => {
        void this.logOut();
      },
      changePassword: (currentPassword, newPassword) => {
        void this.changePassword(currentPassword, newPassword);
      },
      createPlan: (name) => {
        this.createPlan(name);
      },
      openPlan: (plan) => {
        void this.open(plan);
      },
      addGoal: (title, description) => {
        this.addGoal(title, description);
      },
      editGoal: (goal, title, description) => {
        this.editGoal(goal, title, description);
      },
      setGoalState: (goal, state) => {
        this.setGoalState(goal, state);
      },
      removeGoal: (goal) => {
        this.removeGoal(goal);
      },
      addRequirement: (blocker, blocked) => {
        this.addRequirement(blocker, blocked);
      },
      removeRequirement: (blocker, blocked) => {
        this.removeRequirement(blocker, blocked);
      },
    });
  }

  async start(): Promise<void> {
    this.view.setMode("auth");
    this.view.setNotice("Checking the session…", "info");
    const profile = await this.readProfile(true);
    if (profile === null) return;
    await this.restoreAfterSession(profile);
  }

  private async logIn(username: string, password: string): Promise<void> {
    if (this.authBusy) return;
    this.authBusy = true;
    try {
      const result = await postSessionRpc(
        this.config.apiOrigin,
        logInBody(username, password),
      );
      const ok = match(result)
        .with({ kind: "failure" }, ({ failure }) => {
          this.view.setNotice(messageFor(failure), "error");
          return false;
        })
        .with({ kind: "ok" }, () => true)
        .exhaustive();
      if (!ok) return;
      await this.enter(username, true);
    } finally {
      this.authBusy = false;
    }
  }

  private async signUp(input: {
    invite: string;
    username: string;
    password: string;
    timeZone: string;
  }): Promise<void> {
    if (this.authBusy) return;
    this.authBusy = true;
    try {
      const result = await postSessionRpc(
        this.config.apiOrigin,
        signUpBody(input),
      );
      const ok = match(result)
        .with({ kind: "failure" }, ({ failure }) => {
          this.view.setNotice(messageFor(failure), "error");
          return false;
        })
        .with({ kind: "ok" }, () => true)
        .exhaustive();
      if (!ok) return;
      await this.enter(input.username, false);
    } finally {
      this.authBusy = false;
    }
  }

  private async enter(username: string, keepSameUser: boolean): Promise<void> {
    const profile = await this.readProfile(false);
    if (profile === null) return;
    if (profile.username !== username) {
      this.view.setNotice("The server signed in a different account.", "error");
      return;
    }
    this.generation += 1;
    const reuse = keepSameUser && this.cachedUsername === username;
    if (!reuse) {
      if (this.cachedUsername === username) await this.replaceCache();
      else this.cache = null;
      this.plans = emptyPlans();
      this.openPlan = null;
      this.backlog = null;
      this.bindCache(username);
    } else {
      const cache = this.bindCache(username);
      try {
        const snapshot = await cache.load();
        if (snapshot !== null) this.adopt(username, snapshot);
      } catch (error) {
        console.error(error);
        this.view.setNotice(
          "This browser could not read the local copy.",
          "error",
        );
      }
    }
    this.cachedUsername = username;
    this.account = { username: profile.username, timeZone: profile.timeZone };
    await this.persistAccount();
    this.view.clearAuthFields();
    this.view.setMode("workspace");
    this.view.setNotice("", "clear");
    this.render();
    const generation = this.generation;
    const listed = await this.pullPlans(this.plans.version, generation);
    if (listed && this.openPlan !== null && this.generation === generation) {
      const version = this.backlog === null ? 0 : this.backlog.version;
      await this.pullBacklog(this.openPlan, version, generation);
    }
  }

  private async logOut(): Promise<void> {
    const result = await postSessionRpc(this.config.apiOrigin, logOutBody());
    const blocked = match(result)
      .with({ kind: "failure", failure: { kind: "unauthorized" } }, () => false)
      .with(
        { kind: "failure", failure: { kind: "sessionExpired" } },
        () => false,
      )
      .with({ kind: "failure" }, ({ failure }) => {
        this.view.setNotice(messageFor(failure), "error");
        return true;
      })
      .with({ kind: "ok" }, () => false)
      .exhaustive();
    if (blocked) return;
    this.generation += 1;
    this.account = null;
    this.cachedUsername = null;
    this.plans = emptyPlans();
    this.openPlan = null;
    this.backlog = null;
    this.goalsEditable = false;
    await this.replaceCache();
    this.view.setMode("auth");
    this.view.setNotice("", "clear");
    this.render();
  }

  private async changePassword(
    currentPassword: string,
    newPassword: string,
  ): Promise<void> {
    if (this.account === null) return;
    const result = await postSessionRpc(
      this.config.apiOrigin,
      changePasswordBody(currentPassword, newPassword),
    );
    const ok = await match(result)
      .with({ kind: "failure" }, async ({ failure }) => {
        if (this.ended(failure)) await this.loseSession(failure, true);
        else this.view.setNotice(messageFor(failure), "error");
        return false;
      })
      .with({ kind: "ok" }, () => true)
      .exhaustive();
    if (!ok) return;
    this.view.setNotice("Password changed.", "info");
    const form = document.querySelector("#password-form");
    if (form instanceof HTMLFormElement) form.reset();
  }

  private createPlan(name: string): void {
    if (this.account === null) return;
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
    this.render();
    this.kickPlans();
  }

  private async open(plan: string): Promise<void> {
    const generation = this.generation;
    this.openPlan = plan;
    this.goalsEditable = false;
    this.backlog = emptyBacklog();
    this.render();
    const cache = this.cache;
    if (cache === null) return;
    let stored: Awaited<ReturnType<CacheStore["loadBacklog"]>> = null;
    try {
      stored = await cache.loadBacklog(plan);
    } catch (error) {
      console.error(error);
      stored = null;
    }
    if (generation !== this.generation || this.openPlan !== plan) return;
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
    this.view.setBacklogVersion(this.backlog.version);
    await this.persistAccount();
    this.render();
    await this.pullBacklog(plan, this.backlog.version, generation);
  }

  private addGoal(title: string, description: string): void {
    if (this.openPlan === null) return;
    this.enqueueBacklog({
      kind: "setGoal",
      idempotencyKey: newId(),
      goal: goalUri(this.openPlan, newId()),
      title,
      description,
    });
  }

  private editGoal(goal: string, title: string, description: string): void {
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

  private setGoalState(goal: string, state: GoalState): void {
    const current = this.visibleGoal(goal);
    if (current === undefined || current.state === state) return;
    this.enqueueBacklog({
      kind: "setState",
      idempotencyKey: newId(),
      goal,
      state,
    });
  }

  private removeGoal(goal: string): void {
    if (this.visibleGoal(goal) === undefined) return;
    this.enqueueBacklog({ kind: "removeGoal", idempotencyKey: newId(), goal });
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
    this.render();
    this.kickBacklog();
  }

  private addRequirement(blocker: string, blocked: string): void {
    if (this.backlog === null || this.openPlan === null) return;
    if (!hasConfirmedPlan(this.plans, this.openPlan) || !this.goalsEditable)
      return;
    this.enqueueBacklog({
      kind: "addDependencyEdge",
      idempotencyKey: newId(),
      edge: { blocker, blocked },
    });
  }

  private removeRequirement(blocker: string, blocked: string): void {
    if (this.backlog === null || this.openPlan === null) return;
    if (!hasConfirmedPlan(this.plans, this.openPlan) || !this.goalsEditable)
      return;
    this.enqueueBacklog({
      kind: "removeDependencyEdge",
      idempotencyKey: newId(),
      edge: { blocker, blocked },
    });
  }

  private kickPlans(): void {
    const generation = this.generation;
    if (this.planRunning) return;
    this.planRunning = true;
    void this.runPlans(generation)
      .catch(() => {
        if (generation === this.generation)
          this.view.setNotice("Something went wrong in this tab.", "error");
      })
      .finally(() => {
        this.planRunning = false;
        if (generation === this.generation && this.plans.pending.length > 0)
          this.kickPlans();
      });
  }

  private kickBacklog(): void {
    const generation = this.generation;
    if (this.backlogRunning) return;
    this.backlogRunning = true;
    void this.runBacklog(generation)
      .catch(() => {
        if (generation === this.generation)
          this.view.setNotice("Something went wrong in this tab.", "error");
      })
      .finally(() => {
        this.backlogRunning = false;
        if (
          generation === this.generation &&
          this.backlog !== null &&
          this.backlog.pending.length > 0 &&
          this.openPlan !== null &&
          hasConfirmedPlan(this.plans, this.openPlan)
        ) {
          this.kickBacklog();
        }
      });
  }

  private async runPlans(generation: number): Promise<void> {
    let mismatches = 0;
    while (this.plans.pending.length > 0) {
      if (generation !== this.generation) return;
      const command = this.plans.pending[0];
      if (command === undefined) return;
      const hit = await createPlanRpc(this.config.apiOrigin, {
        plan: command.plan,
        name: command.name,
        idempotencyKey: command.idempotencyKey,
        version: this.plans.version,
      });
      if (generation !== this.generation || this.plans.pending[0] !== command)
        return;
      const stop = await match(hit)
        .with({ kind: "ok" }, async ({ value }) => {
          const move = receipt(this.plans.version, value.version);
          if (move === "gap") {
            mismatches += 1;
            if (mismatches > mismatchLimit) {
              this.view.setNotice(
                "The plan list changed repeatedly. The new plan is still waiting.",
                "error",
              );
              return true;
            }
            return !(await this.pullPlans(null, generation));
          }
          mismatches = 0;
          this.plans =
            move === "past"
              ? dropPlanHead(this.plans)
              : takePlan(this.plans, value.version);
          await this.persistPlans();
          this.render();
          if (
            this.openPlan === command.plan &&
            hasConfirmedPlan(this.plans, command.plan)
          ) {
            if (this.backlog === null) this.backlog = emptyBacklog();
            await this.pullBacklog(
              command.plan,
              this.backlog.version,
              generation,
            );
          }
          return false;
        })
        .with(
          { kind: "failure", failure: { kind: "versionMismatch" } },
          async () => {
            mismatches += 1;
            if (mismatches > mismatchLimit) {
              this.view.setNotice(
                "The plan list changed repeatedly. The new plan is still waiting.",
                "error",
              );
              return true;
            }
            return !(await this.pullPlans(null, generation));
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
            this.render();
            this.view.setNotice(messageFor(failure), "error");
            return false;
          },
        )
        .with({ kind: "failure" }, async ({ failure }) => {
          if (this.ended(failure)) await this.loseSession(failure, true);
          else this.view.setNotice(messageFor(failure), "error");
          return true;
        })
        .exhaustive();
      if (stop) return;
    }
  }

  private async runBacklog(generation: number): Promise<void> {
    let mismatches = 0;
    while (this.backlog !== null && this.backlog.pending.length > 0) {
      if (generation !== this.generation) return;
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
      if (
        generation !== this.generation ||
        this.openPlan !== plan ||
        this.backlog === null
      )
        return;
      if (this.backlog.pending[0] !== command) return;
      const backlog = this.backlog;
      const stop = await match(hit)
        .with({ kind: "ok" }, async ({ value }) => {
          const move = receipt(backlog.version, value.version);
          if (move === "gap") {
            mismatches += 1;
            if (mismatches > mismatchLimit) {
              this.view.setNotice(
                "The plan changed repeatedly. The edit is still waiting.",
                "error",
              );
              return true;
            }
            return !(await this.pullBacklog(plan, null, generation));
          }
          mismatches = 0;
          this.backlog =
            move === "past"
              ? dropPendingHead(backlog)
              : takeBacklog(backlog, value.version);
          await this.persistBacklog(plan);
          this.render();
          return false;
        })
        .with(
          { kind: "failure", failure: { kind: "versionMismatch" } },
          async () => {
            mismatches += 1;
            if (mismatches > mismatchLimit) {
              this.view.setNotice(
                "The plan changed repeatedly. The edit is still waiting.",
                "error",
              );
              return true;
            }
            return !(await this.pullBacklog(plan, null, generation));
          },
        )
        .with(
          { kind: "failure", failure: { kind: "refused" } },
          ({ failure }) => {
            mismatches = 0;
            this.backlog = dropPendingHead(backlog);
            this.render();
            this.view.setNotice(messageFor(failure), "error");
            return false;
          },
        )
        .with({ kind: "failure" }, async ({ failure }) => {
          if (this.ended(failure)) await this.loseSession(failure, true);
          else this.view.setNotice(messageFor(failure), "error");
          return true;
        })
        .exhaustive();
      if (stop) return;
    }
  }

  private async pullPlans(
    version: number | null,
    generation: number,
  ): Promise<boolean> {
    const result = await queryPlans(this.config.apiOrigin, version);
    if (generation !== this.generation) return false;
    return match(result)
      .with({ kind: "failure" }, async ({ failure }) => {
        if (this.ended(failure)) await this.loseSession(failure, true);
        else this.view.setNotice(messageFor(failure), "error");
        return false;
      })
      .with({ kind: "ok" }, async ({ value: read }) => {
        const ok = match(read)
          .with({ kind: "unmodified" }, ({ version: confirmed }) => {
            if (confirmed !== this.plans.version) {
              this.view.setNotice(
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
        this.render();
        return true;
      })
      .exhaustive();
  }

  private async pullBacklog(
    plan: string,
    version: number | null,
    generation: number,
  ): Promise<boolean> {
    const result = await queryGoals(this.config.apiOrigin, plan, version);
    if (generation !== this.generation || this.openPlan !== plan) return false;
    return match(result)
      .with(
        { kind: "failure", failure: { kind: "planNotFound" } },
        async ({ failure }) => {
          this.openPlan = null;
          this.backlog = null;
          await this.persistAccount();
          this.render();
          this.view.setNotice(messageFor(failure), "error");
          return false;
        },
      )
      .with({ kind: "failure" }, async ({ failure }) => {
        if (this.ended(failure)) await this.loseSession(failure, true);
        else this.view.setNotice(messageFor(failure), "error");
        return false;
      })
      .with({ kind: "ok" }, async ({ value: read }) => {
        const backlog = this.backlog ?? emptyBacklog();
        this.backlog = backlog;
        const applied = await match(read)
          .with({ kind: "unmodified" }, async ({ version: confirmed }) => {
            if (confirmed !== backlog.version) {
              this.view.setNotice(
                "The server confirmed a backlog this tab does not have.",
                "error",
              );
              return "fail" as const;
            }
            return (await this.confirmBlocks(plan, version, backlog.version))
              ? ("ok" as const)
              : ("fail" as const);
          })
          .with({ kind: "snapshot" }, async ({ version: next, goals }) => {
            const blocks = await queryBlocks(
              this.config.apiOrigin,
              plan,
              version,
            );
            if (generation !== this.generation || this.openPlan !== plan)
              return "fail" as const;
            if (blocks.kind === "failure") {
              this.view.setNotice(messageFor(blocks.failure), "error");
              return "fail" as const;
            }
            return match(blocks.value)
              .with({ kind: "unmodified" }, () => {
                this.view.setNotice(
                  "The server confirmed a block list this tab does not have.",
                  "error",
                );
                return "fail" as const;
              })
              .with({ kind: "snapshot" }, (snapshot) => {
                if (snapshot.version !== next) {
                  if (version !== null) return "retry" as const;
                  this.view.setNotice(
                    "The server confirmed a block list this tab does not have.",
                    "error",
                  );
                  return "fail" as const;
                }
                this.backlog = replaceBacklog(
                  backlog,
                  next,
                  recordsFromWire(goals),
                  snapshot.blocks,
                );
                return "ok" as const;
              })
              .exhaustive();
          })
          .exhaustive();
        if (applied === "retry")
          return this.pullBacklog(plan, null, generation);
        if (applied === "fail") return false;
        await this.persistBacklog(plan);
        if (generation !== this.generation || this.openPlan !== plan)
          return false;
        this.goalsEditable = true;
        this.render();
        return true;
      })
      .exhaustive();
  }

  private async confirmBlocks(
    plan: string,
    requestVersion: number | null,
    expectedVersion: number,
  ): Promise<boolean> {
    const blocks = await queryBlocks(
      this.config.apiOrigin,
      plan,
      requestVersion,
    );
    if (blocks.kind === "failure") {
      this.view.setNotice(messageFor(blocks.failure), "error");
      return false;
    }
    return match(blocks.value)
      .with({ kind: "unmodified" }, ({ version: confirmed }) => {
        if (confirmed !== expectedVersion) {
          this.view.setNotice(
            "The server confirmed a block list this tab does not have.",
            "error",
          );
          return false;
        }
        return true;
      })
      .with({ kind: "snapshot" }, () => {
        this.view.setNotice(
          "The server confirmed a block list this tab does not have.",
          "error",
        );
        return false;
      })
      .exhaustive();
  }

  private async readProfile(
    quietUnauthorized: boolean,
  ): Promise<Account | null> {
    const result = await queryProfile(this.config.apiOrigin);
    return match(result)
      .with({ kind: "failure" }, async ({ failure }) => {
        if (this.ended(failure))
          await this.loseSession(
            failure,
            !(quietUnauthorized && failure.kind === "unauthorized"),
          );
        else {
          this.view.setMode("auth");
          this.view.setNotice(messageFor(failure), "error");
        }
        return null;
      })
      .with({ kind: "ok" }, ({ value: read }) =>
        match(read)
          .with({ kind: "unmodified" }, () => {
            this.view.setNotice(
              "The server sent an unreadable profile.",
              "error",
            );
            return null;
          })
          .with({ kind: "snapshot" }, ({ profile }) => profile)
          .exhaustive(),
      )
      .exhaustive();
  }

  private async loseSession(
    failure: Failure,
    announce: boolean,
  ): Promise<void> {
    this.generation += 1;
    this.account = null;
    this.cachedUsername = null;
    this.plans = emptyPlans();
    this.openPlan = null;
    this.backlog = null;
    this.goalsEditable = false;
    await this.replaceCache();
    this.view.setMode("auth");
    if (announce) this.view.setNotice(messageFor(failure), "error");
    else this.view.setNotice("", "clear");
    this.render();
  }

  private async restoreAfterSession(profile: Account): Promise<void> {
    let cache = this.bindCache(profile.username);
    let snapshot: CacheSnapshot | null = null;
    let cacheFailed = false;
    try {
      snapshot = await cache.load();
    } catch (error) {
      console.error(error);
      cacheFailed = true;
      await this.replaceCache();
      cache = this.bindCache(profile.username);
    }
    if (snapshot !== null) this.adopt(profile.username, snapshot);
    else {
      this.plans = emptyPlans();
      this.openPlan = null;
      this.backlog = null;
    }
    this.account = { username: profile.username, timeZone: profile.timeZone };
    this.cachedUsername = profile.username;
    await this.persistAccount();
    this.view.setMode("workspace");
    if (cacheFailed)
      this.view.setNotice(
        "This browser could not read the local copy.",
        "error",
      );
    else this.view.setNotice("", "clear");
    this.render();
    const generation = this.generation;
    const listed = await this.pullPlans(this.plans.version, generation);
    if (listed && this.openPlan !== null && this.generation === generation) {
      const version = this.backlog === null ? 0 : this.backlog.version;
      await this.pullBacklog(this.openPlan, version, generation);
    }
  }

  private ended(failure: Failure): boolean {
    return failure.kind === "sessionExpired" || failure.kind === "unauthorized";
  }

  private visibleGoal(goal: string) {
    if (this.backlog === null) return undefined;
    return overlayGoals(
      this.backlog.goals,
      this.backlog.blocks,
      this.backlog.pending,
    ).get(goal);
  }

  private adopt(username: string, snapshot: CacheSnapshot): void {
    this.goalsEditable = false;
    this.account = { username, timeZone: snapshot.account.timeZone };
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
    this.view.setPlansVersion(this.plans.version);
    this.view.setBacklogVersion(
      this.backlog === null ? null : this.backlog.version,
    );
  }

  private bindCache(username: string): CacheStore {
    if (this.cache !== null && this.cache.username === username)
      return this.cache;
    this.cache = new CacheStore(this.config.serverName, username);
    return this.cache;
  }

  private async persistAccount(): Promise<void> {
    if (this.account === null || this.cache === null) return;
    try {
      await this.cache.saveAccount({
        timeZone: this.account.timeZone,
        openPlan: this.openPlan,
      });
    } catch {
      this.view.setNotice(
        "This browser could not store the session locally.",
        "error",
      );
    }
  }

  private async persistPlans(): Promise<void> {
    if (this.cache === null) return;
    try {
      await this.cache.savePlans(plansState(this.plans));
      this.view.setPlansVersion(this.plans.version);
    } catch {
      this.view.setNotice(
        "This browser could not store the plan list locally.",
        "error",
      );
    }
  }

  private async persistBacklog(plan: string): Promise<void> {
    if (this.backlog === null || this.cache === null) return;
    try {
      await this.cache.saveBacklog(
        plan,
        encodeBacklog(backlogState(this.backlog)),
      );
      this.view.setBacklogVersion(this.backlog.version);
    } catch {
      this.view.setNotice(
        "This browser could not store the plan locally.",
        "error",
      );
    }
  }

  private async replaceCache(): Promise<void> {
    try {
      if (this.cache !== null) await this.cache.clear();
      else await clearCachesForServer(this.config.serverName);
    } catch {
      this.view.setNotice(
        "This browser could not clear the local copy.",
        "error",
      );
    }
    this.cache = null;
  }

  private render(): void {
    this.view.setWho(this.account === null ? null : this.account.username);
    const plans = visiblePlans(this.plans);
    this.view.paintPlans(plans, this.openPlan);
    const open =
      this.openPlan === null
        ? null
        : (plans.find((plan) => plan.plan === this.openPlan) ?? null);
    const confirmed = open !== null && hasConfirmedPlan(this.plans, open.plan);
    const phase =
      open === null
        ? "ready"
        : !confirmed
          ? "saving"
          : this.goalsEditable
            ? "ready"
            : "loading";
    this.view.showPlan(open, phase);
    if (this.backlog === null || !confirmed)
      this.view.paintGoals(new Map(), []);
    else
      this.view.paintGoals(
        overlayGoals(
          this.backlog.goals,
          this.backlog.blocks,
          this.backlog.pending,
        ),
        visibleBlocks(this.backlog),
      );
  }
}
