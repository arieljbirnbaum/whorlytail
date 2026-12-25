import { match } from "ts-pattern";
import type { PlanRecord } from "../domain/plans.ts";
import { queuedGoalIdsFromMutations } from "../domain/queued.ts";
import {
  cycleReviewRows,
  emptyReviewPlanNotes,
  goalOutcomeRows,
} from "../domain/review.ts";
import { sweepServerCaches } from "../persist.ts";
import type { Profile } from "../protocol/index.ts";
import {
  type ClientConfig,
  changePasswordBody,
  completePasswordResetBody,
  type Failure,
  hasConfirmedPlan,
  logInBody,
  logOutBody,
  postSessionRpc,
  queryPlanSnapshot,
  queryProfile,
  recordsFromWire,
  requestEmailChangeBody,
  requestPasswordResetBody,
  signUpBody,
  verifyEmailBody,
} from "../protocol/index.ts";
import type { CalendarBoard } from "../ui/calendar-live.ts";
import type { View } from "../ui/contract.ts";
import { messageFor } from "./messages.ts";
import {
  NETWORK_RETRY_DELAY_MS,
  retryNetworkFailure,
} from "./network-retry.ts";
import {
  type Account,
  disposeSession,
  hydrateSession,
  openNewSession,
  openRestoredSession,
  paintedGoals,
  paintedPlans,
  type Session,
  type SessionSink,
  selectedPlan,
} from "./session.ts";
import { IdleWorkspace, Workspace, type WorkspaceHandle } from "./workspace.ts";

export class ClientApp {
  private session: Session | null = null;
  private workspace: WorkspaceHandle = new IdleWorkspace();
  private authBusy = false;
  private loadBusy = false;
  private bootHeld = false;
  private loadFailed = false;
  private calendarBusy = false;
  private calendarQueued = false;
  private calendarSession: Session | null = null;
  private calendarFingerprint = "";
  private calendarInFlight = "";
  private readonly calendarCache = new Map<
    string,
    { readonly version: number; readonly board: CalendarBoard }
  >();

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
      requestPasswordReset: (username) => {
        void this.requestPasswordReset(username);
      },
      completePasswordReset: (token, newPassword) => {
        void this.completePasswordReset(token, newPassword);
      },
      verifyEmail: (token) => {
        void this.verifyEmail(token);
      },
      requestEmailChange: (email) => {
        void this.requestEmailChange(email);
      },
      createPlan: (name) => {
        this.workspace.createPlan(name);
      },
      renamePlan: (plan, name) => {
        this.workspace.renamePlan(plan, name);
      },
      openPlan: (plan) => {
        this.workspace.openPlan(plan);
      },
      retryLoad: () => {
        void this.retryLoad();
      },
      addGoal: (plan, title, description) => {
        return this.workspace.addGoal(plan, title, description);
      },
      editGoal: (plan, goal, title, description) => {
        this.workspace.editGoal(plan, goal, title, description);
      },
      putGoal: (plan, goal, title, description) => {
        this.workspace.putGoal(plan, goal, title, description);
      },
      setGoalState: (plan, goal, state) => {
        this.workspace.setGoalState(plan, goal, state);
      },
      removeGoal: (plan, goal) => {
        this.workspace.removeGoal(plan, goal);
      },
      addRequirement: (plan, blocker, blocked) => {
        this.workspace.addRequirement(plan, blocker, blocked);
      },
      removeRequirement: (plan, blocker, blocked) => {
        this.workspace.removeRequirement(plan, blocker, blocked);
      },
      setParent: (plan, child, parent) => {
        this.workspace.setParent(plan, child, parent);
      },
      unsetParent: (plan, goal) => {
        this.workspace.unsetParent(plan, goal);
      },
      setSchedule: (plan, goal, cycle) => {
        this.workspace.setSchedule(plan, goal, cycle);
      },
      unsetSchedule: (plan, goal) => {
        this.workspace.unsetSchedule(plan, goal);
      },
      setDue: (plan, goal, due) => {
        this.workspace.setDue(plan, goal, due);
      },
      unsetDue: (plan, goal) => {
        this.workspace.unsetDue(plan, goal);
      },
      setCycleOutcome: (plan, cycle, outcome) => {
        this.workspace.setCycleOutcome(plan, cycle, outcome);
      },
      setGoalOutcome: (plan, goal, outcome) => {
        this.workspace.setGoalOutcome(plan, goal, outcome);
      },
      appendCycleRemark: (plan, cycle, remark) => {
        this.workspace.appendCycleRemark(plan, cycle, remark);
      },
      removeCycleRemark: (plan, cycle, remark) => {
        this.workspace.removeCycleRemark(plan, cycle, remark);
      },
      replaceCycleRemark: (plan, cycle, previous, text) => {
        this.workspace.replaceCycleRemark(plan, cycle, previous, text);
      },
      finishCycle: (plan, cycle) => {
        this.workspace.finishCycle(plan, cycle);
      },
      unfinishCycle: (plan, cycle) => {
        this.workspace.unfinishCycle(plan, cycle);
      },
      addTrack: (plan) => {
        return this.workspace.addTrack(plan);
      },
      putTrack: (plan, track, index) => {
        this.workspace.putTrack(plan, track, index);
      },
      removeTrack: (plan, track) => {
        this.workspace.removeTrack(plan, track);
      },
      moveTrack: (plan, track, index) => {
        this.workspace.moveTrack(plan, track, index);
      },
      addCycle: (plan, track, timeZone) => {
        return this.workspace.addCycle(plan, track, timeZone);
      },
      addCycleInterval: (plan, track, interval) => {
        return this.workspace.addCycleInterval(plan, track, interval);
      },
      putCycle: (plan, track, cycle, interval) => {
        this.workspace.putCycle(plan, track, cycle, interval);
      },
      removeCycle: (plan, cycle) => {
        this.workspace.removeCycle(plan, cycle);
      },
      setCycleInterval: (plan, cycle, interval) => {
        this.workspace.setCycleInterval(plan, cycle, interval);
      },
      moveCycle: (plan, cycle, track) => {
        this.workspace.moveCycle(plan, cycle, track);
      },
      puntGoal: (plan, input) => {
        return this.workspace.puntGoal(plan, input);
      },
    });
  }

  async start(): Promise<void> {
    if (this.loadBusy) return;
    this.loadBusy = true;
    try {
      await this.startBody();
    } finally {
      this.loadBusy = false;
    }
  }

  private async startBody(): Promise<void> {
    this.view.setMode("boot");
    this.view.setRetryVisible(false);
    this.view.setNotice("", "clear");
    const profile = await this.readProfile(true);
    if (profile !== null) {
      await this.restoreAfterSession(profile);
      return;
    }
    if (this.session !== null) return;
    if (this.bootHeld) return;
    this.view.setMode("auth");
    const verify = new URLSearchParams(window.location.search).get("verify");
    if (verify !== null) await this.verifyEmail(verify);
  }

  private async retryLoad(): Promise<void> {
    if (this.loadBusy) return;
    this.loadBusy = true;
    try {
      this.view.setRetryVisible(false);
      const session = this.session;
      if (session === null) {
        await this.startBody();
        return;
      }
      this.loadFailed = false;
      this.view.setNotice("Loading Whorlytail…", "info");
      await hydrateSession(session, this.sinkFor(session));
      if (this.session !== session) return;
      if (!this.loadFailed) this.view.setNotice("", "clear");
      this.render();
    } finally {
      this.loadBusy = false;
    }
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
      await this.enter(username);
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
      await this.enter(input.username);
    } finally {
      this.authBusy = false;
    }
  }

  private async enter(username: string): Promise<void> {
    const profile = await this.readProfile(false);
    if (profile === null) return;
    if (profile.username !== username) {
      this.view.setNotice("The server signed in a different account.", "error");
      return;
    }
    const account: Account = {
      username: profile.username,
      timeZone: profile.timeZone,
    };
    const previous = this.session;
    const next = openNewSession(this.config, account);
    this.installSession(next);
    if (previous !== null) {
      try {
        await disposeSession(previous);
      } catch (error) {
        console.error(error);
      }
    }
    this.view.clearAuthFields();
    this.view.setMode("workspace");
    this.view.setRetryVisible(false);
    this.view.setVerifiedEmail(
      profile.email === null ? null : profile.email.address,
    );
    this.view.setNotice("", "clear");
    this.render();
    await hydrateSession(next, this.sinkFor(next));
    if (this.session === next) this.render();
  }

  private async logOut(): Promise<void> {
    if (this.authBusy) return;
    this.authBusy = true;
    try {
      const result = await postSessionRpc(this.config.apiOrigin, logOutBody());
      const blocked = match(result)
        .with(
          { kind: "failure", failure: { kind: "unauthorized" } },
          () => false,
        )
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
      await this.clearSession();
      this.view.setMode("auth");
      this.view.setRetryVisible(false);
      this.view.setNotice("", "clear");
      this.render();
    } finally {
      this.authBusy = false;
    }
  }

  private async requestPasswordReset(username: string): Promise<void> {
    if (this.authBusy) return;
    this.authBusy = true;
    try {
      const result = await postSessionRpc(
        this.config.apiOrigin,
        requestPasswordResetBody(username),
      );
      const ok = match(result)
        .with({ kind: "failure" }, ({ failure }) => {
          this.view.setNotice(messageFor(failure), "error");
          return false;
        })
        .with({ kind: "ok" }, () => true)
        .exhaustive();
      if (!ok) return;
      this.view.setNotice(
        "If that account has a verified email, a reset link is on its way.",
        "info",
      );
    } finally {
      this.authBusy = false;
    }
  }

  private async completePasswordReset(
    token: string,
    newPassword: string,
  ): Promise<void> {
    if (this.authBusy) return;
    this.authBusy = true;
    try {
      const result = await postSessionRpc(
        this.config.apiOrigin,
        completePasswordResetBody(token, newPassword),
      );
      const ok = match(result)
        .with({ kind: "failure" }, ({ failure }) => {
          this.view.setNotice(messageFor(failure), "error");
          return false;
        })
        .with({ kind: "ok" }, () => true)
        .exhaustive();
      if (!ok) return;
      this.view.setNotice(
        "Password updated. Log in with the new password.",
        "info",
      );
      const url = new URL(window.location.href);
      url.searchParams.delete("reset");
      window.history.replaceState({}, "", url.toString());
    } finally {
      this.authBusy = false;
    }
  }

  private async verifyEmail(token: string): Promise<void> {
    if (this.authBusy) return;
    this.authBusy = true;
    try {
      const result = await postSessionRpc(
        this.config.apiOrigin,
        verifyEmailBody(token),
      );
      const ok = match(result)
        .with({ kind: "failure" }, ({ failure }) => {
          this.view.setNotice(messageFor(failure), "error");
          return false;
        })
        .with({ kind: "ok" }, () => true)
        .exhaustive();
      if (!ok) return;
      this.view.setNotice("Email confirmed.", "info");
      const url = new URL(window.location.href);
      url.searchParams.delete("verify");
      window.history.replaceState({}, "", url.toString());
    } finally {
      this.authBusy = false;
    }
  }

  private async requestEmailChange(email: string): Promise<void> {
    const session = this.session;
    if (session === null) return;
    const result = await postSessionRpc(
      this.config.apiOrigin,
      requestEmailChangeBody(email),
    );
    const ok = match(result)
      .with({ kind: "failure" }, ({ failure }) => {
        if (ended(failure)) this.dropSession(session, failure, true);
        else this.view.setNotice(messageFor(failure), "error");
        return false;
      })
      .with({ kind: "ok" }, () => true)
      .exhaustive();
    if (!ok) return;
    this.view.setNotice("Check that inbox for a confirmation link.", "info");
  }

  private async changePassword(
    currentPassword: string,
    newPassword: string,
  ): Promise<void> {
    const session = this.session;
    if (session === null) return;
    const result = await postSessionRpc(
      this.config.apiOrigin,
      changePasswordBody(currentPassword, newPassword),
    );
    const ok = match(result)
      .with({ kind: "failure" }, ({ failure }) => {
        if (ended(failure)) this.dropSession(session, failure, true);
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

  private async readProfile(
    quietUnauthorized: boolean,
  ): Promise<Profile | null> {
    const sessionAtStart = this.session;
    const result = await retryNetworkFailure(
      () => queryProfile(this.config.apiOrigin),
      NETWORK_RETRY_DELAY_MS,
    );
    if (result.kind === "failure") {
      const { failure } = result;
      if (ended(failure)) {
        this.bootHeld = false;
        await this.dropSession(
          sessionAtStart,
          failure,
          !(quietUnauthorized && failure.kind === "unauthorized"),
        );
      } else if (quietUnauthorized && sessionAtStart === null) {
        this.bootHeld = true;
        this.view.setMode("boot");
        this.view.setNotice(messageFor(failure), "error");
        this.view.setRetryVisible(true);
      } else {
        this.view.setMode("auth");
        this.view.setNotice(messageFor(failure), "error");
        this.view.setRetryVisible(true);
      }
      return null;
    }
    this.bootHeld = false;
    return match(result.value)
      .with({ kind: "unmodified" }, () => {
        this.view.setNotice("The server sent an unreadable profile.", "error");
        return null;
      })
      .with({ kind: "snapshot" }, ({ profile }) => profile)
      .exhaustive();
  }

  private async dropSession(
    session: Session | null,
    failure: Failure,
    announce: boolean,
  ): Promise<void> {
    if (this.session !== session) return;
    await this.clearSession();
    if (this.session !== null) return;
    this.view.setMode("auth");
    this.view.setRetryVisible(false);
    if (announce) this.view.setNotice(messageFor(failure), "error");
    else this.view.setNotice("", "clear");
    this.render();
  }

  private async restoreAfterSession(profile: Profile): Promise<void> {
    const account: Account = {
      username: profile.username,
      timeZone: profile.timeZone,
    };
    const opened = await openRestoredSession(this.config, account);
    this.installSession(opened.session);
    this.view.setMode("workspace");
    this.view.setRetryVisible(false);
    this.loadFailed = false;
    this.view.setVerifiedEmail(
      profile.email === null ? null : profile.email.address,
    );
    if (opened.cacheFailed)
      this.view.setNotice(
        "This browser could not read the local copy.",
        "error",
      );
    else this.view.setNotice("", "clear");
    this.render();
    await hydrateSession(opened.session, this.sinkFor(opened.session));
    if (this.session === opened.session) this.render();
  }

  private installSession(session: Session): void {
    this.session = session;
    this.workspace = new Workspace(session, this.sinkFor(session));
  }

  private async clearSession(): Promise<void> {
    const previous = this.session;
    this.session = null;
    this.workspace = new IdleWorkspace();
    if (previous !== null) {
      try {
        await disposeSession(previous);
      } catch (error) {
        console.error(error);
        this.view.setNotice(
          "This browser could not clear the local copy.",
          "error",
        );
      }
      return;
    }
    try {
      await sweepServerCaches(this.config.serverName, () => {
        const session = this.session;
        if (session === null) return null;
        return session.cache.databaseName;
      });
    } catch (error) {
      console.error(error);
    }
  }

  private sinkFor(session: Session): SessionSink {
    return {
      changed: () => {
        if (this.session === session) this.render();
      },
      notice: (text, tone) => {
        if (this.session === session) this.view.setNotice(text, tone);
      },
      ended: (failure) => {
        this.dropSession(session, failure, true);
      },
      backlogRefused: () => {
        if (this.session === session) this.view.clearUndoHistory();
      },
      loadFailed: () => {
        if (this.session !== session) return;
        this.loadFailed = true;
        this.view.setRetryVisible(true);
      },
      loadSucceeded: () => {
        if (this.session !== session) return;
        this.loadFailed = false;
        this.view.setRetryVisible(false);
      },
    };
  }

  private render(): void {
    const session = this.session;
    this.view.setWho(session === null ? null : session.account.username);
    if (session === null) {
      this.view.setPlansVersion(0);
      this.view.setBacklogVersion(null);
      this.view.setQueuedWrites(0);
      this.view.setQueuedGoals(new Set());
      this.view.paintPlans([], null);
      this.view.showPlan(null, "ready");
      this.view.paintGoals(
        new Map(),
        [],
        [],
        [],
        [],
        [],
        emptyReviewPlanNotes(),
        null,
      );
      this.view.paintCalendarBoards([]);
      this.resetCalendar();
      return;
    }
    const selected = selectedPlan(session);
    this.view.setPlansVersion(session.plans.version);
    this.view.setBacklogVersion(
      session.loaded === null ? null : session.loaded.backlog.version,
    );
    const backlogPending =
      session.loaded === null ? 0 : session.loaded.backlog.pending.length;
    this.view.setQueuedWrites(session.plans.pending.length + backlogPending);
    const pendingMutations =
      session.loaded === null
        ? []
        : session.loaded.backlog.pending.map((command) => command.mutation);
    this.view.setQueuedGoals(queuedGoalIdsFromMutations(pendingMutations));
    const plans = paintedPlans(session);
    this.view.paintPlans(plans, selected);
    const open =
      selected === null
        ? null
        : (plans.find((plan) => plan.plan === selected) ?? null);
    const confirmed =
      open !== null && hasConfirmedPlan(session.plans, open.plan);
    const loaded = session.loaded;
    const phase =
      open === null
        ? "ready"
        : !confirmed
          ? "saving"
          : loaded?.goalsEditable
            ? "ready"
            : "loading";
    this.view.showPlan(open, phase);
    const timeZone = open?.effectiveTimeZone ?? session.account.timeZone;
    if (selected === null || loaded === null || !confirmed)
      this.view.paintGoals(
        new Map(),
        [],
        [],
        [],
        [],
        [],
        emptyReviewPlanNotes(),
        timeZone,
      );
    else {
      const painted = paintedGoals(session, selected);
      this.view.paintGoals(
        painted.goals,
        painted.blocks,
        painted.parents,
        painted.tracks,
        painted.schedule,
        painted.dues,
        painted.notes,
        timeZone,
      );
    }
    this.syncCalendarSession(session);
    this.view.paintCalendarBoards(this.cachedCalendarBoards(session));
    this.kickCalendar(session);
  }

  private resetCalendar(): void {
    this.calendarCache.clear();
    this.calendarSession = null;
    this.calendarFingerprint = "";
    this.calendarInFlight = "";
    this.calendarQueued = false;
  }

  private syncCalendarSession(session: Session): void {
    if (this.calendarSession === session) return;
    this.calendarCache.clear();
    this.calendarSession = session;
    this.calendarFingerprint = "";
    this.calendarInFlight = "";
    this.calendarQueued = false;
  }

  private kickCalendar(session: Session): void {
    const fingerprint = calendarLoadFingerprint(session);
    if (this.calendarBusy) {
      if (fingerprint !== this.calendarInFlight) this.calendarQueued = true;
      return;
    }
    if (fingerprint === this.calendarFingerprint) return;
    this.calendarBusy = true;
    this.calendarInFlight = fingerprint;
    void this.loadCalendar(session, fingerprint).finally(() => {
      this.calendarBusy = false;
      if (!this.calendarQueued) return;
      this.calendarQueued = false;
      const current = this.session;
      if (current !== null) this.kickCalendar(current);
    });
  }

  private cachedCalendarBoards(session: Session): CalendarBoard[] {
    const boards: CalendarBoard[] = [];
    const selected = selectedPlan(session);
    for (const plan of paintedPlans(session)) {
      if (!hasConfirmedPlan(session.plans, plan.plan)) continue;
      if (selected === plan.plan) {
        const painted = boardFromPainted(session, plan);
        if (painted !== null) {
          boards.push(painted);
          continue;
        }
      }
      const cached = this.calendarCache.get(plan.plan);
      if (cached !== undefined) boards.push(cached.board);
    }
    return boards;
  }

  private async loadCalendar(
    session: Session,
    fingerprint: string,
  ): Promise<void> {
    const selected = selectedPlan(session);
    const confirmed = paintedPlans(session).filter((plan) =>
      hasConfirmedPlan(session.plans, plan.plan),
    );
    await Promise.all(
      confirmed.map((plan) => this.loadCalendarPlan(session, plan, selected)),
    );
    if (this.session !== session || session.disposed) return;
    this.calendarFingerprint = fingerprint;
    this.view.paintCalendarBoards(this.cachedCalendarBoards(session));
  }

  private async loadCalendarPlan(
    session: Session,
    plan: PlanRecord,
    selected: string | null,
  ): Promise<void> {
    if (selected === plan.plan) {
      const painted = boardFromPainted(session, plan);
      if (painted !== null && session.loaded !== null) {
        this.calendarCache.set(plan.plan, {
          version: session.loaded.backlog.version,
          board: painted,
        });
        return;
      }
    }
    const cached = this.calendarCache.get(plan.plan);
    const version = cached === undefined ? null : cached.version;
    const read = await retryNetworkFailure(
      () => queryPlanSnapshot(session.config.apiOrigin, plan.plan, version),
      NETWORK_RETRY_DELAY_MS,
    );
    if (this.session !== session || session.disposed) return;
    if (read.kind !== "ok") return;
    if (read.value.kind === "unmodified") return;
    const snapshot = read.value.snapshot;
    this.calendarCache.set(plan.plan, {
      version: read.value.version,
      board: {
        plan,
        goals: recordsFromWire(snapshot.goals),
        tracks: snapshot.tracks,
        schedule: snapshot.schedule,
        parents: snapshot.parents,
        blocks: snapshot.blocks,
        dues: snapshot.dues,
        cycleReviews: snapshot.cycleReviews,
        goalOutcomes: snapshot.goalOutcomes,
      },
    });
  }
}

function calendarLoadFingerprint(session: Session): string {
  const confirmed = paintedPlans(session)
    .filter((plan) => hasConfirmedPlan(session.plans, plan.plan))
    .map((plan) => plan.plan)
    .join(",");
  const loaded = session.loaded;
  const loadedPart =
    loaded === null ? "" : `${loaded.plan}:${String(loaded.backlog.version)}`;
  return `${String(session.plans.version)}|${confirmed}|${loadedPart}`;
}

function boardFromPainted(
  session: Session,
  plan: PlanRecord,
): CalendarBoard | null {
  if (session.loaded === null || session.loaded.plan !== plan.plan) return null;
  const painted = paintedGoals(session, plan.plan);
  return {
    plan,
    goals: painted.goals,
    tracks: painted.tracks,
    schedule: painted.schedule,
    parents: painted.parents,
    blocks: painted.blocks,
    dues: painted.dues,
    cycleReviews: cycleReviewRows(painted.notes),
    goalOutcomes: goalOutcomeRows(painted.notes),
  };
}

function ended(failure: Failure): boolean {
  return failure.kind === "sessionExpired" || failure.kind === "unauthorized";
}
