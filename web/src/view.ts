import type { DependencyEdge } from "./domain/dependencies.ts";
import type { GoalRecord, GoalState } from "./domain/goals.ts";
import type { ParentLink } from "./domain/parents.ts";
import type { PlanRecord } from "./domain/plans.ts";
import type { DueRow, SchedulePlacement } from "./domain/schedule.ts";
import type { WireTrackRow } from "./domain/tracks.ts";
import { IntentBus } from "./intent/bus.ts";
import { PlanBoard } from "./scene/board.ts";
import { DoScreenView } from "./view/do-screen.ts";
import { EditorDock } from "./view/editor-dock.ts";
import { FocusShell } from "./view/focus-shell.ts";

export interface SignUpInput {
  readonly invite: string;
  readonly username: string;
  readonly password: string;
  readonly timeZone: string;
}

export interface ViewActions {
  logIn(username: string, password: string): void;
  signUp(input: SignUpInput): void;
  logOut(): void;
  changePassword(currentPassword: string, newPassword: string): void;
  createPlan(name: string): void;
  openPlan(plan: string): void;
  addGoal(plan: string, title: string, description: string): void;
  editGoal(
    plan: string,
    goal: string,
    title: string,
    description: string,
  ): void;
  setGoalState(plan: string, goal: string, state: GoalState): void;
  removeGoal(plan: string, goal: string): void;
  addRequirement(plan: string, blocker: string, blocked: string): void;
  removeRequirement(plan: string, blocker: string, blocked: string): void;
  setParent(plan: string, child: string, parent: string): void;
  unsetParent(plan: string, goal: string): void;
  addTrack(plan: string): void;
  addCycle(plan: string, track: string, timeZone: string): void;
}

export interface View {
  bind(actions: ViewActions): void;
  setMode(mode: "auth" | "workspace"): void;
  setNotice(text: string, tone: "error" | "info" | "clear"): void;
  setWho(username: string | null): void;
  clearAuthFields(): void;
  setPlansVersion(version: number): void;
  setBacklogVersion(version: number | null): void;
  paintPlans(plans: readonly PlanRecord[], openPlan: string | null): void;
  showPlan(
    plan: PlanRecord | null,
    phase: "saving" | "loading" | "ready",
  ): void;
  paintGoals(
    goals: ReadonlyMap<string, GoalRecord>,
    blocks: readonly DependencyEdge[],
    parents: readonly ParentLink[],
    tracks: readonly WireTrackRow[],
    schedule: readonly SchedulePlacement[],
    dues: readonly DueRow[],
    timeZone: string,
  ): void;
}

export function createView(document: Document): View {
  const root = document.createElement("div");
  root.className = "shell";
  root.innerHTML = shellHtml;
  document.body.replaceChildren(root);
  fillTimeZones(requiredElement(root, "time-zones", HTMLDataListElement));
  const signupZone = requiredElement(root, "signup-zone", HTMLInputElement);
  const browserZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (typeof browserZone === "string" && browserZone.length > 0)
    signupZone.value = browserZone;

  const notice = requiredElement(root, "notice", HTMLElement);
  const auth = requiredElement(root, "auth", HTMLElement);
  const workspace = requiredElement(root, "workspace", HTMLElement);
  const sessionActions = requiredElement(root, "session-actions", HTMLElement);
  const who = requiredElement(root, "who", HTMLElement);
  const loginForm = requiredElement(root, "login-form", HTMLFormElement);
  const signupForm = requiredElement(root, "signup-form", HTMLFormElement);
  const passwordPanel = requiredElement(root, "password-panel", HTMLElement);
  const passwordForm = requiredElement(root, "password-form", HTMLFormElement);
  const planList = requiredElement(root, "plan-list", HTMLElement);
  const planEmpty = requiredElement(root, "plan-empty", HTMLElement);
  const plansPane = requiredElement(root, "plans-pane", HTMLElement);
  const planDetail = requiredElement(root, "plan-detail", HTMLElement);
  const planHeading = requiredElement(root, "plan-heading", HTMLElement);
  const planMode = requiredElement(root, "plan-mode", HTMLElement);
  const planSaving = requiredElement(root, "plan-saving", HTMLElement);
  const planLoading = requiredElement(root, "plan-loading", HTMLElement);
  const goalForm = requiredElement(root, "goal-form", HTMLFormElement);
  const goalList = requiredElement(root, "goal-list", HTMLElement);
  const goalEmpty = requiredElement(root, "goal-empty", HTMLElement);
  const nowAnchor = requiredElement(root, "do-now-anchor", HTMLElement);
  const experimentsPanel = requiredElement(
    root,
    "experiments-panel",
    HTMLElement,
  );
  const showSettings = requiredElement(
    root,
    "show-settings",
    HTMLButtonElement,
  );
  const focusToggle = requiredElement(root, "focus-toggle", HTMLButtonElement);
  const boardHost = requiredElement(root, "plan-board", HTMLElement);
  const focusPanel = requiredElement(root, "focus-panel", HTMLElement);
  const trayChrome = requiredElement(root, "tray-chrome", HTMLElement);
  const reviewPanel = requiredElement(root, "review-panel", HTMLElement);
  const reviewHeading = requiredElement(root, "review-heading", HTMLElement);
  const reviewClose = requiredElement(root, "review-close", HTMLButtonElement);
  const reviewBody = requiredElement(root, "review-body", HTMLElement);
  const editorHost = requiredElement(root, "editor-dock", HTMLElement);
  const jumpNow = requiredElement(root, "jump-now", HTMLButtonElement);
  const boardEmpty = requiredElement(root, "board-empty", HTMLElement);
  const boardEmptyCopy = requiredElement(root, "board-empty-copy", HTMLElement);
  const addTrackButton = requiredElement(root, "add-track", HTMLButtonElement);
  const addCycleButton = requiredElement(root, "add-cycle", HTMLButtonElement);

  const bus = new IntentBus();
  const board = new PlanBoard(boardHost, bus);
  let boardReady: Promise<void> | null = null;
  const ensureBoard = (): Promise<void> => {
    if (boardReady === null) {
      boardReady = board.mount().catch((error: unknown) => {
        boardReady = null;
        console.error(error);
      });
    }
    return boardReady;
  };

  const focus = new FocusShell(
    planDetail,
    planMode,
    focusToggle,
    boardHost,
    focusPanel,
    trayChrome,
    reviewPanel,
    reviewHeading,
    bus,
    board,
  );
  const dock = new EditorDock(editorHost);
  const plans = new PlanListView(planList, planEmpty);
  const goals = new DoScreenView(
    goalList,
    goalEmpty,
    nowAnchor,
    experimentsPanel,
  );

  let selectedGoal: string | null = null;
  let lastGoals: ReadonlyMap<string, GoalRecord> = new Map();
  let lastSchedule: readonly SchedulePlacement[] = [];
  let lastTracks: readonly WireTrackRow[] = [];
  let lastTimeZone = "UTC";
  let emptyTrackTarget: string | null = null;

  const syncBoardEmpty = (): void => {
    const plan = planDetail.dataset.plan;
    const ready =
      plan !== undefined &&
      planSaving.hasAttribute("hidden") &&
      planLoading.hasAttribute("hidden");
    const focusOpen = focus.isOpen();
    if (!ready || focusOpen) {
      setHidden(boardEmpty, true);
      emptyTrackTarget = null;
      return;
    }
    if (lastTracks.length === 0) {
      boardEmptyCopy.textContent = "Add a track to open the calendar.";
      setHidden(addTrackButton, false);
      setHidden(addCycleButton, true);
      setHidden(boardEmpty, false);
      emptyTrackTarget = null;
      return;
    }
    const bare = lastTracks.find((row) => row.cycles.length === 0);
    if (bare !== undefined) {
      boardEmptyCopy.textContent =
        "Add a cycle on this track so goals can be scheduled.";
      setHidden(addTrackButton, true);
      setHidden(addCycleButton, false);
      setHidden(boardEmpty, false);
      emptyTrackTarget = bare.track;
      return;
    }
    setHidden(boardEmpty, true);
    emptyTrackTarget = null;
  };

  const syncDock = (): void => {
    if (selectedGoal === null) {
      dock.setGoal(null, "", "");
      return;
    }
    const record = lastGoals.get(selectedGoal);
    if (record === undefined) {
      selectedGoal = null;
      dock.setGoal(null, "", "");
      return;
    }
    dock.setGoal(record.id, record.title, record.description);
  };

  const paintReview = (
    cycle: string | null,
    goalsMap: ReadonlyMap<string, GoalRecord>,
    schedule: readonly SchedulePlacement[],
  ): void => {
    if (cycle === null) {
      reviewBody.replaceChildren();
      return;
    }
    const occupants = schedule
      .filter((row) => row.cycle === cycle)
      .map((row) => goalsMap.get(row.goal))
      .filter((goal): goal is GoalRecord => goal !== undefined);
    const finished = occupants.filter(
      (goal) => goal.state === "completed" || goal.state === "cancelled",
    );
    const unfinished = occupants.filter(
      (goal) => goal.state === "inProgress" || goal.state === "needsAction",
    );
    const frag = document.createDocumentFragment();
    frag.append(
      bucketSection("Finished", finished),
      bucketSection("Unfinished", unfinished),
    );
    const outcome = document.createElement("label");
    outcome.append(document.createTextNode("Cycle outcome"));
    const outcomeField = document.createElement("textarea");
    outcomeField.setAttribute("aria-label", "Cycle outcome");
    outcomeField.placeholder = "Close-out note (persists when wire exists)";
    outcome.append(outcomeField);
    frag.append(outcome);
    reviewBody.replaceChildren(frag);
  };

  bus.subscribe((intent) => {
    if (intent.kind === "selectGoal") {
      selectedGoal = intent.goal;
      syncDock();
      highlightSelected(goalList, selectedGoal);
    }
  });

  goalList.addEventListener("click", (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const article = target.closest("article.goal");
    if (!(article instanceof HTMLElement)) return;
    const goal = article.dataset.goal;
    if (goal === undefined) return;
    bus.publish({ kind: "selectGoal", goal });
  });

  const view: View = {
    bind(actions) {
      loginForm.addEventListener("submit", (event) => {
        event.preventDefault();
        actions.logIn(
          fieldValue(loginForm, "username"),
          fieldValue(loginForm, "password"),
        );
      });
      signupForm.addEventListener("submit", (event) => {
        event.preventDefault();
        actions.signUp({
          invite: fieldValue(signupForm, "invite"),
          username: fieldValue(signupForm, "username"),
          password: fieldValue(signupForm, "password"),
          timeZone: fieldValue(signupForm, "timeZone"),
        });
      });
      requiredElement(root, "logout", HTMLButtonElement).addEventListener(
        "click",
        () => {
          actions.logOut();
        },
      );
      requiredElement(
        root,
        "show-password",
        HTMLButtonElement,
      ).addEventListener("click", () => {
        if (passwordPanel.hasAttribute("hidden"))
          passwordPanel.removeAttribute("hidden");
        else passwordPanel.setAttribute("hidden", "");
      });
      passwordForm.addEventListener("submit", (event) => {
        event.preventDefault();
        actions.changePassword(
          fieldValue(passwordForm, "currentPassword"),
          fieldValue(passwordForm, "newPassword"),
        );
      });
      requiredElement(
        root,
        "create-plan-form",
        HTMLFormElement,
      ).addEventListener("submit", (event) => {
        event.preventDefault();
        const form = requiredElement(root, "create-plan-form", HTMLFormElement);
        const name = fieldValue(form, "name");
        form.reset();
        actions.createPlan(name);
      });
      goalForm.addEventListener("submit", (event) => {
        event.preventDefault();
        const plan = planDetail.dataset.plan;
        if (plan === undefined) return;
        const title = fieldValue(goalForm, "title");
        const description = fieldValue(goalForm, "description");
        goalForm.reset();
        actions.addGoal(plan, title, description);
      });
      showSettings.addEventListener("click", () => {
        if (experimentsPanel.hasAttribute("hidden"))
          experimentsPanel.removeAttribute("hidden");
        else experimentsPanel.setAttribute("hidden", "");
      });
      jumpNow.addEventListener("click", () => {
        bus.publish({ kind: "jumpToNow" });
      });
      reviewClose.addEventListener("click", () => {
        bus.publish({ kind: "closeReview" });
      });
      addTrackButton.addEventListener("click", () => {
        const plan = planDetail.dataset.plan;
        if (plan === undefined) return;
        actions.addTrack(plan);
      });
      addCycleButton.addEventListener("click", () => {
        const plan = planDetail.dataset.plan;
        if (plan === undefined || emptyTrackTarget === null) return;
        actions.addCycle(plan, emptyTrackTarget, lastTimeZone);
      });
      plans.bind(actions);
      goals.bind(actions);
      dock.bind(actions);
    },
    setMode(mode) {
      const signedIn = mode === "workspace";
      setHidden(auth, signedIn);
      setHidden(workspace, !signedIn);
      setHidden(sessionActions, !signedIn);
      if (!signedIn) {
        passwordPanel.setAttribute("hidden", "");
        passwordForm.reset();
      }
    },
    setNotice(text, tone) {
      notice.textContent = text;
      if (tone === "clear" || text.length === 0) notice.removeAttribute("role");
      else if (tone === "error") notice.setAttribute("role", "alert");
      else notice.setAttribute("role", "status");
    },
    setWho(username) {
      who.textContent = username === null ? "" : `Signed in as ${username}`;
    },
    clearAuthFields() {
      loginForm.reset();
      signupForm.reset();
      const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (typeof zone === "string" && zone.length > 0) signupZone.value = zone;
    },
    setPlansVersion(version) {
      plansPane.dataset.plansVersion = String(version);
    },
    setBacklogVersion(version) {
      if (version === null) delete planDetail.dataset.backlogVersion;
      else planDetail.dataset.backlogVersion = String(version);
    },
    paintPlans(listed, openPlan) {
      plans.paint(listed, openPlan);
    },
    showPlan(plan, phase) {
      if (plan === null) {
        planDetail.setAttribute("hidden", "");
        delete planDetail.dataset.plan;
        goals.setPlan(null);
        dock.setPlan(null);
        focus.setPlan(null);
        selectedGoal = null;
        syncDock();
        return;
      }
      planDetail.removeAttribute("hidden");
      planDetail.dataset.plan = plan.plan;
      goals.setPlan(plan.plan);
      dock.setPlan(plan.plan);
      focus.setPlan(plan.plan);
      planHeading.textContent = plan.name;
      setHidden(planSaving, phase !== "saving");
      setHidden(planLoading, phase !== "loading");
      const ready = phase === "ready";
      // Add-goal lives on tray chrome (Focus closed); hide when Focus open or not ready.
      setHidden(goalForm, !ready || focus.isOpen());
      setHidden(
        goalEmpty,
        phase === "saving" || goalList.childElementCount > 0,
      );
      void ensureBoard();
    },
    paintGoals(listed, blocks, parents, tracks, schedule, dues, timeZone) {
      lastGoals = listed;
      lastSchedule = schedule;
      lastTracks = tracks;
      lastTimeZone = timeZone;
      goals.paint({
        goals: listed,
        blocks,
        parents,
        tracks,
        schedule,
        dues,
        timeZone,
      });
      const blocking =
        !planSaving.hasAttribute("hidden") ||
        !planLoading.hasAttribute("hidden");
      setHidden(goalEmpty, blocking || listed.size > 0);
      setHidden(goalForm, blocking || focus.isOpen());
      syncDock();
      syncBoardEmpty();
      highlightSelected(goalList, selectedGoal);
      paintReview(focus.reviewCycleId(), listed, schedule);
      void ensureBoard().then(() => {
        board.paint({
          goals: listed,
          blocks,
          parents,
          tracks,
          schedule,
          dues,
          timeZone,
          nowMs: Date.now(),
        });
        board.setFocusOpen(focus.isOpen());
      });
    },
  };

  // Re-apply add-goal / review when Focus or Review chrome changes.
  bus.subscribe((intent) => {
    if (
      intent.kind === "toggleFocus" ||
      intent.kind === "setFocus" ||
      intent.kind === "closeReview" ||
      intent.kind === "openCycleReview"
    ) {
      queueMicrotask(() => {
        const ready = planDetail.dataset.plan !== undefined;
        const blocking =
          !planSaving.hasAttribute("hidden") ||
          !planLoading.hasAttribute("hidden");
        setHidden(goalForm, blocking || !ready || focus.isOpen());
        syncBoardEmpty();
        paintReview(focus.reviewCycleId(), lastGoals, lastSchedule);
      });
    }
  });

  return view;
}

function bucketSection(
  title: string,
  goals: readonly GoalRecord[],
): HTMLElement {
  const section = document.createElement("section");
  section.className = "review-bucket";
  const heading = document.createElement("h4");
  heading.textContent = title;
  section.append(heading);
  if (goals.length === 0) {
    const empty = document.createElement("p");
    empty.className = "empty";
    empty.textContent = "None";
    section.append(empty);
    return section;
  }
  const list = document.createElement("ul");
  for (const goal of goals) {
    const item = document.createElement("li");
    item.textContent = `${goal.title} (${goal.state})`;
    list.append(item);
  }
  section.append(list);
  return section;
}

function highlightSelected(list: HTMLElement, selected: string | null): void {
  for (const node of list.querySelectorAll("article.goal")) {
    if (!(node instanceof HTMLElement)) continue;
    if (selected !== null && node.dataset.goal === selected)
      node.dataset.selected = "true";
    else delete node.dataset.selected;
  }
}

class PlanListView {
  private readonly rows = new Map<string, HTMLLIElement>();
  private readonly records = new Map<string, PlanRecord>();
  private actions: ViewActions | null = null;

  constructor(
    private readonly list: HTMLElement,
    private readonly empty: HTMLElement,
  ) {}

  bind(actions: ViewActions): void {
    this.actions = actions;
  }

  paint(plans: readonly PlanRecord[], openPlan: string | null): void {
    const ordered = [...plans].sort(comparePlans);
    const seen = new Set<string>();
    for (const plan of ordered) {
      seen.add(plan.plan);
      let row = this.rows.get(plan.plan);
      if (row === undefined) {
        row = this.createRow(plan);
        this.rows.set(plan.plan, row);
        this.records.set(plan.plan, plan);
      } else if (this.records.get(plan.plan) !== plan) {
        writePlan(row, plan);
        this.records.set(plan.plan, plan);
      }
      const button = row.querySelector("button");
      if (button instanceof HTMLButtonElement) {
        if (plan.plan === openPlan) button.setAttribute("aria-current", "true");
        else button.removeAttribute("aria-current");
      }
      this.list.append(row);
    }
    for (const [id, row] of this.rows) {
      if (seen.has(id)) continue;
      row.remove();
      this.rows.delete(id);
      this.records.delete(id);
    }
    setHidden(this.empty, ordered.length > 0);
  }

  private createRow(plan: PlanRecord): HTMLLIElement {
    const row = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    button.className = "plan-button";
    const name = document.createElement("span");
    name.className = "plan-name";
    const zone = document.createElement("span");
    zone.className = "plan-zone";
    button.append(name, zone);
    button.addEventListener("click", () => {
      this.actions?.openPlan(plan.plan);
    });
    row.append(button);
    writePlan(row, plan);
    return row;
  }
}

function writePlan(row: HTMLElement, plan: PlanRecord): void {
  const name = row.querySelector(".plan-name");
  const zone = row.querySelector(".plan-zone");
  if (name !== null) name.textContent = plan.name;
  if (zone !== null) zone.textContent = plan.effectiveTimeZone;
}

function comparePlans(left: PlanRecord, right: PlanRecord): number {
  if (left.createdAt < right.createdAt) return -1;
  if (left.createdAt > right.createdAt) return 1;
  if (left.plan < right.plan) return -1;
  if (left.plan > right.plan) return 1;
  return 0;
}

function fieldValue(form: HTMLFormElement, name: string): string {
  const element = form.elements.namedItem(name);
  if (
    element instanceof HTMLInputElement ||
    element instanceof HTMLTextAreaElement
  )
    return element.value;
  return "";
}

function setHidden(element: HTMLElement, hidden: boolean): void {
  if (hidden) element.setAttribute("hidden", "");
  else element.removeAttribute("hidden");
}

function fillTimeZones(list: HTMLDataListElement): void {
  let names: readonly string[];
  try {
    names = Intl.supportedValuesOf("timeZone");
  } catch {
    return;
  }
  for (const name of names) {
    const option = document.createElement("option");
    option.value = name;
    list.append(option);
  }
}

function requiredElement<T extends Element>(
  root: ParentNode,
  id: string,
  type: new () => T,
): T {
  const found = root.querySelector(`#${CSS.escape(id)}`);
  if (!(found instanceof type)) throw new Error(`missing #${id}`);
  return found;
}

const shellHtml = `
<header class="top">
  <div>
    <h1>Whorlytail</h1>
    <p class="who" id="who"></p>
  </div>
  <div class="actions" id="session-actions" hidden>
    <button type="button" id="show-password">Change password</button>
    <button type="button" id="logout">Log out</button>
  </div>
</header>
<p class="notice" id="notice"></p>
<div class="auth" id="auth">
  <section class="panel">
    <h2 id="login-title">Log in</h2>
    <form id="login-form" aria-labelledby="login-title">
      <label>Username <input name="username" autocomplete="username" required></label>
      <label>Password <input name="password" type="password" autocomplete="current-password" required></label>
      <button type="submit">Log in</button>
    </form>
  </section>
  <section class="panel">
    <h2 id="signup-title">Sign up</h2>
    <form id="signup-form" aria-labelledby="signup-title">
      <label>Invite code <input name="invite" autocomplete="off" required></label>
      <label>Username <input name="username" autocomplete="username" required></label>
      <label>Password <input name="password" type="password" autocomplete="new-password" required></label>
      <label>Time zone <input id="signup-zone" name="timeZone" list="time-zones" autocomplete="off" required></label>
      <datalist id="time-zones"></datalist>
      <button type="submit">Sign up</button>
    </form>
  </section>
</div>
<div class="workspace" id="workspace" hidden>
  <section class="panel" id="password-panel" hidden>
    <h2 id="password-title">Change password</h2>
    <form id="password-form" aria-labelledby="password-title">
      <label>Current password <input name="currentPassword" type="password" autocomplete="current-password" required></label>
      <label>New password <input name="newPassword" type="password" autocomplete="new-password" required></label>
      <button type="submit">Save password</button>
    </form>
  </section>
  <section class="panel" id="plans-pane">
    <h2>Plans</h2>
    <p class="empty" id="plan-empty">No plans yet.</p>
    <ul class="plan-list" id="plan-list"></ul>
    <form id="create-plan-form" aria-label="Create plan">
      <label>Name <input name="name" required></label>
      <button type="submit">Create plan</button>
    </form>
  </section>
  <section class="detail" id="plan-detail" hidden data-focus="open">
    <div class="plan-toolbar">
      <h2 id="plan-heading"></h2>
      <p class="mode-label" id="plan-mode">Focus</p>
      <button type="button" id="focus-toggle" aria-pressed="true">Close Focus</button>
      <button type="button" id="jump-now" class="ghost">Jump to now</button>
      <button type="button" id="show-settings" class="ghost">Settings</button>
    </div>
    <p class="saving" id="plan-saving" hidden>Saving this plan…</p>
    <p class="saving" id="plan-loading" hidden>Loading goals…</p>
    <section class="experiments" id="experiments-panel" hidden></section>
    <div class="plan-workspace">
      <div class="plan-board" id="plan-board" data-mode="chronometer">
        <div class="board-empty" id="board-empty" hidden>
          <p class="board-empty-copy" id="board-empty-copy">Add a track to open the calendar.</p>
          <button type="button" id="add-track">Add track</button>
          <button type="button" id="add-cycle" hidden>Add cycle</button>
        </div>
      </div>
      <div class="tray-chrome" id="tray-chrome" hidden>
        <form id="goal-form" aria-label="Add goal">
          <label>Title <input name="title"></label>
          <label>Description <textarea name="description"></textarea></label>
          <button type="submit">Add goal</button>
        </form>
      </div>
      <div class="focus-panel" id="focus-panel">
        <p class="empty" id="goal-empty">No goals yet.</p>
        <div class="do" id="goal-list" aria-label="Focus">
          <p class="do-anchor" id="do-now-anchor" hidden>Now</p>
        </div>
        <aside class="editor-dock" id="editor-dock" aria-label="Goal editor"></aside>
      </div>
    </div>
    <section class="review-panel" id="review-panel" hidden>
      <div class="review-toolbar">
        <h3 id="review-heading">Review</h3>
        <button type="button" id="review-close" class="ghost">Close review</button>
      </div>
      <div id="review-body"></div>
    </section>
  </section>
</div>
`;
