import { match } from "ts-pattern";
import type { GoalState } from "../domain/goals.ts";
import { sweepServerCaches } from "../persist.ts";
import {
  type ClientConfig,
  changePasswordBody,
  type Failure,
  hasConfirmedPlan,
  logInBody,
  logOutBody,
  postSessionRpc,
  queryProfile,
  signUpBody,
} from "../protocol/index.ts";
import type { View } from "../view.ts";
import { messageFor } from "./messages.ts";
import {
  type Account,
  addGoal,
  addRequirement,
  createPlan,
  disposeSession,
  editGoal,
  hydrateSession,
  loadPlan,
  openNewSession,
  openRestoredSession,
  openReusingSession,
  paintedGoals,
  paintedPlans,
  removeGoal,
  removeRequirement,
  type Session,
  type SessionSink,
  setGoalState,
} from "./session.ts";

type Workspace = {
  readonly createPlan: (name: string) => void;
  readonly openPlan: (plan: string) => void;
  readonly addGoal: (plan: string, title: string, description: string) => void;
  readonly editGoal: (
    plan: string,
    goal: string,
    title: string,
    description: string,
  ) => void;
  readonly setGoalState: (plan: string, goal: string, state: GoalState) => void;
  readonly removeGoal: (plan: string, goal: string) => void;
  readonly addRequirement: (
    plan: string,
    blocker: string,
    blocked: string,
  ) => void;
  readonly removeRequirement: (
    plan: string,
    blocker: string,
    blocked: string,
  ) => void;
};

const idleWorkspace: Workspace = {
  createPlan: () => undefined,
  openPlan: () => undefined,
  addGoal: () => undefined,
  editGoal: () => undefined,
  setGoalState: () => undefined,
  removeGoal: () => undefined,
  addRequirement: () => undefined,
  removeRequirement: () => undefined,
};

export class ClientApp {
  private session: Session | null = null;
  private selectedPlan: string | null = null;
  private workspace: Workspace = idleWorkspace;
  private authBusy = false;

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
        this.workspace.createPlan(name);
      },
      openPlan: (plan) => {
        this.workspace.openPlan(plan);
      },
      addGoal: (plan, title, description) => {
        this.workspace.addGoal(plan, title, description);
      },
      editGoal: (plan, goal, title, description) => {
        this.workspace.editGoal(plan, goal, title, description);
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
    const account: Account = {
      username: profile.username,
      timeZone: profile.timeZone,
    };
    const previous = this.session;
    const reuse =
      keepSameUser &&
      previous !== null &&
      previous.account.username === username;
    let next: Session;
    let rememberedPlan: string | null = null;
    let cacheFailed = false;
    if (reuse && previous !== null) {
      const opened = await openReusingSession(this.config, account, previous);
      next = opened.session;
      rememberedPlan = opened.rememberedPlan;
      cacheFailed = opened.cacheFailed;
    } else {
      next = openNewSession(this.config, account);
    }
    this.installSession(next, rememberedPlan);
    if (previous !== null && previous !== next) void disposeSession(previous);
    this.view.clearAuthFields();
    this.view.setMode("workspace");
    if (cacheFailed)
      this.view.setNotice(
        "This browser could not read the local copy.",
        "error",
      );
    else this.view.setNotice("", "clear");
    this.render();
    const selected = await hydrateSession(
      next,
      this.sinkFor(next),
      rememberedPlan,
    );
    if (this.session === next) {
      this.selectedPlan = selected;
      this.render();
    }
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
      this.clearSession();
      this.view.setMode("auth");
      this.view.setNotice("", "clear");
      this.render();
    } finally {
      this.authBusy = false;
    }
  }

  private async changePassword(
    currentPassword: string,
    newPassword: string,
  ): Promise<void> {
    if (this.session === null) return;
    const result = await postSessionRpc(
      this.config.apiOrigin,
      changePasswordBody(currentPassword, newPassword),
    );
    const ok = match(result)
      .with({ kind: "failure" }, ({ failure }) => {
        if (ended(failure)) this.dropCurrentSession(failure, true);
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
  ): Promise<Account | null> {
    const result = await queryProfile(this.config.apiOrigin);
    return match(result)
      .with({ kind: "failure" }, ({ failure }) => {
        if (ended(failure))
          this.dropCurrentSession(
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

  private dropCurrentSession(failure: Failure, announce: boolean): void {
    this.clearSession();
    this.view.setMode("auth");
    if (announce) this.view.setNotice(messageFor(failure), "error");
    else this.view.setNotice("", "clear");
    this.render();
  }

  private dropSession(
    session: Session,
    failure: Failure,
    announce: boolean,
  ): void {
    if (this.session !== session) return;
    this.dropCurrentSession(failure, announce);
  }

  private async restoreAfterSession(profile: Account): Promise<void> {
    const opened = await openRestoredSession(this.config, profile);
    this.installSession(opened.session, opened.rememberedPlan);
    this.view.setMode("workspace");
    if (opened.cacheFailed)
      this.view.setNotice(
        "This browser could not read the local copy.",
        "error",
      );
    else this.view.setNotice("", "clear");
    this.render();
    const selected = await hydrateSession(
      opened.session,
      this.sinkFor(opened.session),
      opened.rememberedPlan,
    );
    if (this.session === opened.session) {
      this.selectedPlan = selected;
      this.render();
    }
  }

  private installSession(session: Session, selectedPlan: string | null): void {
    this.session = session;
    this.selectedPlan = selectedPlan;
    const sink = this.sinkFor(session);
    this.workspace = {
      createPlan: (name) => {
        this.selectedPlan = createPlan(session, sink, name);
        this.render();
      },
      openPlan: (plan) => {
        this.selectedPlan = plan;
        this.render();
        void loadPlan(session, sink, plan).then(() => {
          if (this.session === session) this.render();
        });
      },
      addGoal: (plan, title, description) => {
        addGoal(session, sink, plan, title, description);
      },
      editGoal: (plan, goal, title, description) => {
        editGoal(session, sink, plan, goal, title, description);
      },
      setGoalState: (plan, goal, state) => {
        setGoalState(session, sink, plan, goal, state);
      },
      removeGoal: (plan, goal) => {
        removeGoal(session, sink, plan, goal);
      },
      addRequirement: (plan, blocker, blocked) => {
        addRequirement(session, sink, plan, blocker, blocked);
      },
      removeRequirement: (plan, blocker, blocked) => {
        removeRequirement(session, sink, plan, blocker, blocked);
      },
    };
  }

  private clearSession(): void {
    const previous = this.session;
    this.session = null;
    this.selectedPlan = null;
    this.workspace = idleWorkspace;
    if (previous !== null) {
      void disposeSession(previous);
      return;
    }
    void sweepServerCaches(this.config.serverName, () => {
      const session = this.session;
      if (session === null) return null;
      return session.cache.databaseName;
    }).catch(() => undefined);
  }

  private sinkFor(session: Session): SessionSink {
    return {
      changed: () => {
        if (this.session !== session) return;
        if (session.loaded === null) this.selectedPlan = null;
        this.render();
      },
      notice: (text, tone) => {
        if (this.session === session) this.view.setNotice(text, tone);
      },
      ended: (failure) => {
        this.dropSession(session, failure, true);
      },
    };
  }

  private render(): void {
    const session = this.session;
    this.view.setWho(session === null ? null : session.account.username);
    if (session === null) {
      this.view.setPlansVersion(0);
      this.view.setBacklogVersion(null);
      this.view.paintPlans([], null);
      this.view.showPlan(null, "ready");
      this.view.paintGoals(new Map(), []);
      return;
    }
    const selected = this.selectedPlan;
    this.view.setPlansVersion(session.plans.version);
    this.view.setBacklogVersion(
      session.loaded === null || session.loaded.plan !== selected
        ? null
        : session.loaded.backlog.version,
    );
    const plans = paintedPlans(session);
    this.view.paintPlans(plans, selected);
    const open =
      selected === null
        ? null
        : (plans.find((plan) => plan.plan === selected) ?? null);
    const confirmed =
      open !== null && hasConfirmedPlan(session.plans, open.plan);
    const loaded =
      selected !== null &&
      session.loaded !== null &&
      session.loaded.plan === selected
        ? session.loaded
        : null;
    const phase =
      open === null
        ? "ready"
        : !confirmed
          ? "saving"
          : loaded?.goalsEditable
            ? "ready"
            : "loading";
    this.view.showPlan(open, phase);
    if (selected === null || loaded === null || !confirmed)
      this.view.paintGoals(new Map(), []);
    else {
      const painted = paintedGoals(session, selected);
      this.view.paintGoals(painted.goals, painted.blocks);
    }
  }
}

function ended(failure: Failure): boolean {
  return failure.kind === "sessionExpired" || failure.kind === "unauthorized";
}
