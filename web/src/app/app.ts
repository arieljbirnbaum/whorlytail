import { match } from "ts-pattern";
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
import { type Account, ClientSession, type SessionSink } from "./session.ts";

export class ClientApp {
  private session: ClientSession | null = null;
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
        this.session?.createPlan(name);
      },
      openPlan: (plan) => {
        void this.session?.open(plan);
      },
      addGoal: (title, description) => {
        this.session?.addGoal(title, description);
      },
      editGoal: (goal, title, description) => {
        this.session?.editGoal(goal, title, description);
      },
      setGoalState: (goal, state) => {
        this.session?.setGoalState(goal, state);
      },
      removeGoal: (goal) => {
        this.session?.removeGoal(goal);
      },
      addRequirement: (blocker, blocked) => {
        this.session?.addRequirement(blocker, blocked);
      },
      removeRequirement: (blocker, blocked) => {
        this.session?.removeRequirement(blocker, blocked);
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
    let next: ClientSession;
    let cacheFailed = false;
    if (reuse && previous !== null) {
      const opened = await ClientSession.openReusing(
        this.config,
        (self) => this.sinkFor(self),
        account,
        previous,
      );
      next = opened.session;
      cacheFailed = opened.cacheFailed;
    } else {
      next = ClientSession.openNew(
        this.config,
        (self) => this.sinkFor(self),
        account,
      );
    }
    this.session = next;
    if (previous !== null && previous !== next) void previous.dispose();
    this.view.clearAuthFields();
    this.view.setMode("workspace");
    if (cacheFailed)
      this.view.setNotice(
        "This browser could not read the local copy.",
        "error",
      );
    else this.view.setNotice("", "clear");
    this.render();
    await next.hydrate();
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
    session: ClientSession,
    failure: Failure,
    announce: boolean,
  ): void {
    if (this.session !== session) return;
    this.dropCurrentSession(failure, announce);
  }

  private async restoreAfterSession(profile: Account): Promise<void> {
    const opened = await ClientSession.openRestored(
      this.config,
      (self) => this.sinkFor(self),
      profile,
    );
    this.session = opened.session;
    this.view.setMode("workspace");
    if (opened.cacheFailed)
      this.view.setNotice(
        "This browser could not read the local copy.",
        "error",
      );
    else this.view.setNotice("", "clear");
    this.render();
    await opened.session.hydrate();
  }

  private clearSession(): void {
    const previous = this.session;
    this.session = null;
    if (previous !== null) {
      void previous.dispose();
      return;
    }
    void sweepServerCaches(this.config.serverName, () => {
      const session = this.session;
      if (session === null) return null;
      return session.cache.databaseName;
    }).catch(() => undefined);
  }

  private sinkFor(session: ClientSession): SessionSink {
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
    this.view.setPlansVersion(session.plans.version);
    this.view.setBacklogVersion(
      session.backlog === null ? null : session.backlog.version,
    );
    const plans = session.paintedPlans();
    this.view.paintPlans(plans, session.openPlan);
    const open =
      session.openPlan === null
        ? null
        : (plans.find((plan) => plan.plan === session.openPlan) ?? null);
    const confirmed =
      open !== null && hasConfirmedPlan(session.plans, open.plan);
    const phase =
      open === null
        ? "ready"
        : !confirmed
          ? "saving"
          : session.goalsEditable
            ? "ready"
            : "loading";
    this.view.showPlan(open, phase);
    if (session.backlog === null || !confirmed)
      this.view.paintGoals(new Map(), []);
    else {
      const painted = session.paintedGoals();
      this.view.paintGoals(painted.goals, painted.blocks);
    }
  }
}

function ended(failure: Failure): boolean {
  return failure.kind === "sessionExpired" || failure.kind === "unauthorized";
}
