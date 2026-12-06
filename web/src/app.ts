import { match } from "ts-pattern";
import {
  type BacklogCommand,
  type BacklogModel,
  dropPendingHead,
  emptyBacklog,
  type GoalState,
  overlayGoals,
  replaceBacklog,
  takeBacklog,
} from "./goals.ts";
import { goalUri, newId, planUri } from "./ids.ts";
import { messageFor } from "./messages.ts";
import { type CacheSnapshot, CacheStore } from "./persist.ts";
import {
  type CreatePlanCommand,
  dropPlanHead,
  emptyPlans,
  hasConfirmedPlan,
  type PlanModel,
  type PlanRecord,
  replacePlans,
  takePlan,
  visiblePlans,
} from "./plans.ts";
import {
  type ClientConfig,
  changePasswordBody,
  createPlanBody,
  type Failure,
  goalsQuery,
  listPlansQuery,
  logInBody,
  logOutBody,
  parseAccepted,
  parseGoalsRead,
  parsePlansRead,
  parseProfileRead,
  profileQuery,
  recordsFromWire,
  removeGoalBody,
  setGoalBody,
  setStateBody,
  signUpBody,
} from "./protocol.ts";
import { receipt } from "./receipt.ts";
import { postJson, resultFailure } from "./transport.ts";
import type { View } from "./view.ts";

const mismatchLimit = 3;

interface Account {
  readonly username: string;
  readonly timeZone: string;
}

type WriteHit =
  | { readonly kind: "accepted"; readonly version: number }
  | { readonly kind: "versionMismatch" }
  | { readonly kind: "refused"; readonly failure: Failure }
  | { readonly kind: "stop"; readonly failure: Failure };

export class ClientApp {
  private cache: CacheStore | null = null;
  private generation = 0;
  private authBusy = false;
  private planRunning = false;
  private backlogRunning = false;
  private account: Account | null = null;
  private cachedUsername: string | null = null;
  private plans: PlanModel = emptyPlans();
  private openPlan: string | null = null;
  private backlog: BacklogModel | null = null;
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
      const failure = await this.postSession(logInBody(username, password));
      if (failure !== null) {
        this.view.setNotice(messageFor(failure), "error");
        return;
      }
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
      const failure = await this.postSession(signUpBody(input));
      if (failure !== null) {
        this.view.setNotice(messageFor(failure), "error");
        return;
      }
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
    const failure = await this.postSession(logOutBody());
    if (
      failure !== null &&
      failure.kind !== "unauthorized" &&
      failure.kind !== "sessionExpired"
    ) {
      this.view.setNotice(messageFor(failure), "error");
      return;
    }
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
    const failure = await this.postSession(
      changePasswordBody(currentPassword, newPassword),
    );
    if (failure !== null) {
      if (this.ended(failure)) await this.loseSession(failure, true);
      else this.view.setNotice(messageFor(failure), "error");
      return;
    }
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
      confirmed: this.plans.confirmed,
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
      this.backlog = {
        version: stored.version,
        confirmed: new Map(stored.goals.map((goal) => [goal.id, goal])),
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
      confirmed: this.backlog.confirmed,
      pending: [...this.backlog.pending, command],
    };
    this.render();
    this.kickBacklog();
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
      const hit = await this.sendPlan(command, this.plans.version);
      if (generation !== this.generation || this.plans.pending[0] !== command)
        return;
      if (hit.kind === "accepted") {
        const move = receipt(this.plans.version, hit.version);
        if (move === "gap") {
          mismatches += 1;
          if (mismatches > mismatchLimit) {
            this.view.setNotice(
              "The plan list changed repeatedly. The new plan is still waiting.",
              "error",
            );
            return;
          }
          const pulled = await this.pullPlans(null, generation);
          if (!pulled) return;
          continue;
        }
        mismatches = 0;
        this.plans =
          move === "past"
            ? dropPlanHead(this.plans)
            : takePlan(this.plans, hit.version);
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
        continue;
      }
      if (hit.kind === "versionMismatch") {
        mismatches += 1;
        if (mismatches > mismatchLimit) {
          this.view.setNotice(
            "The plan list changed repeatedly. The new plan is still waiting.",
            "error",
          );
          return;
        }
        const pulled = await this.pullPlans(null, generation);
        if (!pulled) return;
        continue;
      }
      if (hit.kind === "refused") {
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
        this.view.setNotice(messageFor(hit.failure), "error");
        continue;
      }
      if (this.ended(hit.failure)) {
        await this.loseSession(hit.failure, true);
        return;
      }
      this.view.setNotice(messageFor(hit.failure), "error");
      return;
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
      const hit = await this.sendBacklog(plan, command, version);
      if (
        generation !== this.generation ||
        this.openPlan !== plan ||
        this.backlog === null
      )
        return;
      if (this.backlog.pending[0] !== command) return;
      if (hit.kind === "accepted") {
        const move = receipt(this.backlog.version, hit.version);
        if (move === "gap") {
          mismatches += 1;
          if (mismatches > mismatchLimit) {
            this.view.setNotice(
              "The plan changed repeatedly. The edit is still waiting.",
              "error",
            );
            return;
          }
          const pulled = await this.pullBacklog(plan, null, generation);
          if (!pulled) return;
          continue;
        }
        mismatches = 0;
        this.backlog =
          move === "past"
            ? dropPendingHead(this.backlog)
            : takeBacklog(this.backlog, hit.version);
        await this.persistBacklog(plan);
        this.render();
        continue;
      }
      if (hit.kind === "versionMismatch") {
        mismatches += 1;
        if (mismatches > mismatchLimit) {
          this.view.setNotice(
            "The plan changed repeatedly. The edit is still waiting.",
            "error",
          );
          return;
        }
        const pulled = await this.pullBacklog(plan, null, generation);
        if (!pulled) return;
        continue;
      }
      if (hit.kind === "refused") {
        mismatches = 0;
        this.backlog = dropPendingHead(this.backlog);
        this.render();
        this.view.setNotice(messageFor(hit.failure), "error");
        continue;
      }
      if (this.ended(hit.failure)) {
        await this.loseSession(hit.failure, true);
        return;
      }
      this.view.setNotice(messageFor(hit.failure), "error");
      return;
    }
  }

  private async pullPlans(
    version: number | null,
    generation: number,
  ): Promise<boolean> {
    const result = await postJson(
      this.config.apiOrigin,
      "/query",
      listPlansQuery(version),
    );
    if (generation !== this.generation) return false;
    const failure = resultFailure(result);
    if (failure !== null) {
      if (this.ended(failure)) await this.loseSession(failure, true);
      else this.view.setNotice(messageFor(failure), "error");
      return false;
    }
    if (result.kind !== "json") return false;
    let read: ReturnType<typeof parsePlansRead>;
    try {
      read = parsePlansRead(result.body);
    } catch (error) {
      console.error(error);
      this.view.setNotice("The server sent an unreadable plan list.", "error");
      return false;
    }
    if (read.plans === null) {
      if (read.version !== this.plans.version) {
        this.view.setNotice(
          "The server confirmed a plan list this tab does not have.",
          "error",
        );
        return false;
      }
    } else {
      this.plans = replacePlans(this.plans, read.version, read.plans);
    }
    await this.persistPlans();
    this.render();
    return true;
  }

  private async pullBacklog(
    plan: string,
    version: number | null,
    generation: number,
  ): Promise<boolean> {
    const result = await postJson(
      this.config.apiOrigin,
      "/query",
      goalsQuery(plan, version),
    );
    if (generation !== this.generation || this.openPlan !== plan) return false;
    const failure = resultFailure(result);
    if (failure !== null) {
      if (this.ended(failure)) await this.loseSession(failure, true);
      else if (failure.kind === "planNotFound") {
        this.openPlan = null;
        this.backlog = null;
        await this.persistAccount();
        this.render();
        this.view.setNotice(messageFor(failure), "error");
      } else this.view.setNotice(messageFor(failure), "error");
      return false;
    }
    if (result.kind !== "json") return false;
    let read: ReturnType<typeof parseGoalsRead>;
    try {
      read = parseGoalsRead(result.body);
    } catch (error) {
      console.error(error);
      this.view.setNotice("The server sent an unreadable backlog.", "error");
      return false;
    }
    if (this.backlog === null) this.backlog = emptyBacklog();
    if (read.goals === null) {
      if (read.version !== this.backlog.version) {
        this.view.setNotice(
          "The server confirmed a backlog this tab does not have.",
          "error",
        );
        return false;
      }
    } else {
      this.backlog = replaceBacklog(
        this.backlog,
        read.version,
        recordsFromWire(read.goals),
      );
    }
    await this.persistBacklog(plan);
    if (generation !== this.generation || this.openPlan !== plan) return false;
    this.goalsEditable = true;
    this.render();
    return true;
  }

  private async sendPlan(
    command: CreatePlanCommand,
    version: number,
  ): Promise<WriteHit> {
    const result = await postJson(
      this.config.apiOrigin,
      "/rpc",
      createPlanBody({
        plan: command.plan,
        name: command.name,
        idempotencyKey: command.idempotencyKey,
        version,
      }),
    );
    return writeHit(result);
  }

  private async sendBacklog(
    plan: string,
    command: BacklogCommand,
    version: number,
  ): Promise<WriteHit> {
    return writeHit(
      await postJson(
        this.config.apiOrigin,
        "/rpc",
        backlogBody(plan, command, version),
      ),
    );
  }

  private async postSession(body: unknown): Promise<Failure | null> {
    const result = await postJson(this.config.apiOrigin, "/rpc", body);
    const failure = resultFailure(result);
    if (failure !== null) return failure;
    if (result.kind !== "json") return { kind: "unreadable" };
    try {
      parseAccepted(result.body);
    } catch (error) {
      console.error(error);
      return { kind: "unreadable" };
    }
    return null;
  }

  private async readProfile(
    quietUnauthorized: boolean,
  ): Promise<Account | null> {
    const result = await postJson(
      this.config.apiOrigin,
      "/query",
      profileQuery(),
    );
    const failure = resultFailure(result);
    if (failure !== null) {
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
    }
    if (result.kind !== "json") return null;
    try {
      const read = parseProfileRead(result.body);
      if (read.profile === null) throw new Error("profile read omitted result");
      return read.profile;
    } catch (error) {
      console.error(error);
      this.view.setNotice("The server sent an unreadable profile.", "error");
      return null;
    }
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
    return overlayGoals(this.backlog.confirmed, this.backlog.pending).get(goal);
  }

  private adopt(username: string, snapshot: CacheSnapshot): void {
    this.goalsEditable = false;
    this.account = { username, timeZone: snapshot.account.timeZone };
    this.plans = {
      version: snapshot.plans.version,
      confirmed: [...snapshot.plans.plans],
      pending: [],
    };
    this.openPlan = snapshot.account.openPlan;
    if (this.openPlan === null || snapshot.backlog === null)
      this.backlog = this.openPlan === null ? null : emptyBacklog();
    else {
      this.backlog = {
        version: snapshot.backlog.version,
        confirmed: new Map(
          snapshot.backlog.goals.map((goal) => [goal.id, goal]),
        ),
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
      await this.cache.savePlans({
        version: this.plans.version,
        plans: this.plans.confirmed,
      });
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
      await this.cache.saveBacklog(plan, {
        version: this.backlog.version,
        goals: [...this.backlog.confirmed.values()],
      });
      this.view.setBacklogVersion(this.backlog.version);
    } catch {
      this.view.setNotice(
        "This browser could not store the plan locally.",
        "error",
      );
    }
  }

  private async replaceCache(): Promise<void> {
    if (this.cache === null) return;
    try {
      await this.cache.clear();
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
    if (this.backlog === null || !confirmed) this.view.paintGoals(new Map());
    else
      this.view.paintGoals(
        overlayGoals(this.backlog.confirmed, this.backlog.pending),
      );
  }
}

function writeHit(result: Awaited<ReturnType<typeof postJson>>): WriteHit {
  const failure = resultFailure(result);
  if (failure !== null) {
    if (failure.kind === "versionMismatch") return { kind: "versionMismatch" };
    if (failure.kind === "refused") return { kind: "refused", failure };
    return { kind: "stop", failure };
  }
  if (result.kind !== "json")
    return { kind: "stop", failure: { kind: "unreadable" } };
  try {
    const accepted = parseAccepted(result.body);
    if (accepted.version === null)
      throw new Error("accepted write missing version");
    return { kind: "accepted", version: accepted.version };
  } catch (error) {
    console.error(error);
    return { kind: "stop", failure: { kind: "unreadable" } };
  }
}

function backlogBody(
  plan: string,
  command: BacklogCommand,
  version: number,
): unknown {
  return match(command)
    .with({ kind: "setGoal" }, (setGoal) =>
      setGoalBody({
        plan,
        goal: setGoal.goal,
        title: setGoal.title,
        description: setGoal.description,
        idempotencyKey: setGoal.idempotencyKey,
        version,
      }),
    )
    .with({ kind: "setState" }, (setState) =>
      setStateBody({
        plan,
        goal: setState.goal,
        state: setState.state,
        idempotencyKey: setState.idempotencyKey,
        version,
      }),
    )
    .with({ kind: "removeGoal" }, (remove) =>
      removeGoalBody({
        plan,
        goal: remove.goal,
        idempotencyKey: remove.idempotencyKey,
        version,
      }),
    )
    .exhaustive();
}
