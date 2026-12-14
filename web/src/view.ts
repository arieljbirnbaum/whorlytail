import { createApp, h, ref, type App as VueApp } from "vue";
import type { DependencyEdge } from "./domain/dependencies.ts";
import { type DoExperiments, initialDoExperiments } from "./domain/do.ts";
import type { GoalRecord, GoalState } from "./domain/goals.ts";
import type { ParentLink } from "./domain/parents.ts";
import type { PlanRecord } from "./domain/plans.ts";
import type { DueRow, SchedulePlacement } from "./domain/schedule.ts";
import type { WireTrackRow } from "./domain/tracks.ts";
import { IntentBus } from "./intent/bus.ts";
import { PlanBoard } from "./scene/board.ts";
import AuthPanel from "./shell/AuthPanel.vue";
import DoExperimentsPanel from "./shell/DoExperimentsPanel.vue";
import FocusBandsPanel from "./shell/FocusBandsPanel.vue";
import PlansPanel from "./shell/PlansPanel.vue";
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

  const notice = requiredElement(root, "notice", HTMLElement);
  const auth = requiredElement(root, "auth", HTMLElement);
  const workspace = requiredElement(root, "workspace", HTMLElement);
  const authMount: {
    app: VueApp | null;
    clear: (() => void) | null;
    actions: ViewActions | null;
  } = { app: null, clear: null, actions: null };
  const sessionActions = requiredElement(root, "session-actions", HTMLElement);
  const who = requiredElement(root, "who", HTMLElement);
  const passwordPanel = requiredElement(root, "password-panel", HTMLElement);
  const passwordForm = requiredElement(root, "password-form", HTMLFormElement);
  const plansPane = requiredElement(root, "plans-pane", HTMLElement);
  const plansMount: {
    app: VueApp | null;
    paint:
      | ((plans: readonly PlanRecord[], openPlan: string | null) => void)
      | null;
  } = { app: null, paint: null };
  const experimentsMount: { app: VueApp | null } = { app: null };
  const focusBandsMount: {
    app: VueApp | null;
    paint:
      | ((
          goals: ReadonlyMap<string, GoalRecord>,
          blocks: readonly DependencyEdge[],
          parents: readonly ParentLink[],
          tracks: readonly WireTrackRow[],
          schedule: readonly SchedulePlacement[],
          dues: readonly DueRow[],
          timeZone: string,
        ) => void)
      | null;
    setPlan: ((plan: string | null) => void) | null;
    getExperiments: (() => DoExperiments) | null;
    setExperiments: ((next: DoExperiments) => void) | null;
  } = {
    app: null,
    paint: null,
    setPlan: null,
    getExperiments: null,
    setExperiments: null,
  };
  const planDetail = requiredElement(root, "plan-detail", HTMLElement);
  const planHeading = requiredElement(root, "plan-heading", HTMLElement);
  const planMode = requiredElement(root, "plan-mode", HTMLElement);
  const planSaving = requiredElement(root, "plan-saving", HTMLElement);
  const planLoading = requiredElement(root, "plan-loading", HTMLElement);
  const goalForm = requiredElement(root, "goal-form", HTMLFormElement);
  const goalList = requiredElement(root, "goal-list", HTMLElement);
  const goalEmpty = requiredElement(root, "goal-empty", HTMLElement);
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

  bus.subscribe("selectGoal", (intent) => {
    selectedGoal = intent.goal;
    syncDock();
    highlightSelected(goalList, selectedGoal);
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
      authMount.actions = actions;
      if (authMount.app === null) {
        authMount.app = createApp(AuthPanel, {
          onLogIn: (username: string, password: string) => {
            authMount.actions?.logIn(username, password);
          },
          onSignUp: (input: SignUpInput) => {
            authMount.actions?.signUp(input);
          },
        });
        const instance = authMount.app.mount(auth) as unknown as {
          clear: () => void;
        };
        authMount.clear = () => {
          instance.clear();
        };
      }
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
      if (plansMount.app === null) {
        plansMount.app = createApp(PlansPanel, {
          onOpenPlan: (plan: string) => {
            actions.openPlan(plan);
          },
          onCreatePlan: (name: string) => {
            actions.createPlan(name);
          },
        });
        const instance = plansMount.app.mount(plansPane) as unknown as {
          paint: (
            plans: readonly PlanRecord[],
            openPlan: string | null,
          ) => void;
        };
        plansMount.paint = (listed, openPlan) => {
          instance.paint(listed, openPlan);
        };
      }
      if (focusBandsMount.app === null) {
        focusBandsMount.app = createApp(FocusBandsPanel, {
          onEditGoal: (
            plan: string,
            goal: string,
            title: string,
            description: string,
          ) => {
            actions.editGoal(plan, goal, title, description);
          },
          onSetGoalState: (plan: string, goal: string, state: GoalState) => {
            actions.setGoalState(plan, goal, state);
          },
          onRemoveGoal: (plan: string, goal: string) => {
            actions.removeGoal(plan, goal);
          },
          onAddRequirement: (
            plan: string,
            blocker: string,
            blocked: string,
          ) => {
            actions.addRequirement(plan, blocker, blocked);
          },
          onRemoveRequirement: (
            plan: string,
            blocker: string,
            blocked: string,
          ) => {
            actions.removeRequirement(plan, blocker, blocked);
          },
          onSetParent: (plan: string, child: string, parent: string) => {
            actions.setParent(plan, child, parent);
          },
          onUnsetParent: (plan: string, goal: string) => {
            actions.unsetParent(plan, goal);
          },
        });
        const instance = focusBandsMount.app.mount(goalList) as unknown as {
          paint: (input: {
            readonly goals: ReadonlyMap<string, GoalRecord>;
            readonly blocks: readonly DependencyEdge[];
            readonly parents: readonly ParentLink[];
            readonly tracks: readonly WireTrackRow[];
            readonly schedule: readonly SchedulePlacement[];
            readonly dues: readonly DueRow[];
            readonly timeZone: string;
          }) => void;
          setPlan: (plan: string | null) => void;
          getExperiments: () => DoExperiments;
          setExperiments: (next: DoExperiments) => void;
        };
        focusBandsMount.paint = (
          goals,
          blocks,
          parents,
          tracks,
          schedule,
          dues,
          timeZone,
        ) => {
          instance.paint({
            goals,
            blocks,
            parents,
            tracks,
            schedule,
            dues,
            timeZone,
          });
        };
        focusBandsMount.setPlan = (plan) => {
          instance.setPlan(plan);
        };
        focusBandsMount.getExperiments = () => instance.getExperiments();
        focusBandsMount.setExperiments = (next) => {
          instance.setExperiments(next);
        };
      }
      if (experimentsMount.app === null) {
        experimentsMount.app = createApp({
          setup() {
            const experiments = ref<DoExperiments>(
              focusBandsMount.getExperiments?.() ?? initialDoExperiments(),
            );
            return () =>
              h(DoExperimentsPanel, {
                modelValue: experiments.value,
                "onUpdate:modelValue": (next: DoExperiments) => {
                  experiments.value = next;
                  focusBandsMount.setExperiments?.(next);
                },
              });
          },
        });
        experimentsMount.app.mount(experimentsPanel);
      }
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
      authMount.clear?.();
    },
    setPlansVersion(version) {
      plansPane.dataset.plansVersion = String(version);
    },
    setBacklogVersion(version) {
      if (version === null) delete planDetail.dataset.backlogVersion;
      else planDetail.dataset.backlogVersion = String(version);
    },
    paintPlans(listed, openPlan) {
      plansMount.paint?.(listed, openPlan);
    },
    showPlan(plan, phase) {
      if (plan === null) {
        planDetail.setAttribute("hidden", "");
        delete planDetail.dataset.plan;
        focusBandsMount.setPlan?.(null);
        dock.setPlan(null);
        focus.setPlan(null);
        selectedGoal = null;
        syncDock();
        return;
      }
      planDetail.removeAttribute("hidden");
      planDetail.dataset.plan = plan.plan;
      focusBandsMount.setPlan?.(plan.plan);
      dock.setPlan(plan.plan);
      focus.setPlan(plan.plan);
      planHeading.textContent = plan.name;
      setHidden(planSaving, phase !== "saving");
      setHidden(planLoading, phase !== "loading");
      const ready = phase === "ready";
      // Add-goal lives on tray chrome (Focus closed); hide when Focus open or not ready.
      setHidden(goalForm, !ready || focus.isOpen());
      if (phase !== "ready") setHidden(goalEmpty, true);
      void ensureBoard();
    },
    paintGoals(listed, blocks, parents, tracks, schedule, dues, timeZone) {
      lastGoals = listed;
      lastSchedule = schedule;
      lastTracks = tracks;
      lastTimeZone = timeZone;
      focusBandsMount.paint?.(
        listed,
        blocks,
        parents,
        tracks,
        schedule,
        dues,
        timeZone,
      );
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
  const refreshChrome = (): void => {
    queueMicrotask(() => {
      const ready = planDetail.dataset.plan !== undefined;
      const blocking =
        !planSaving.hasAttribute("hidden") ||
        !planLoading.hasAttribute("hidden");
      setHidden(goalForm, blocking || !ready || focus.isOpen());
      syncBoardEmpty();
      paintReview(focus.reviewCycleId(), lastGoals, lastSchedule);
    });
  };
  bus.subscribe("toggleFocus", refreshChrome);
  bus.subscribe("setFocus", refreshChrome);
  bus.subscribe("closeReview", refreshChrome);
  bus.subscribe("openCycleReview", refreshChrome);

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
<div class="auth" id="auth"></div>
<div class="workspace" id="workspace" hidden>
  <section class="panel" id="password-panel" hidden>
    <h2 id="password-title">Change password</h2>
    <form id="password-form" aria-labelledby="password-title">
      <label>Current password <input name="currentPassword" type="password" autocomplete="current-password" required></label>
      <label>New password <input name="newPassword" type="password" autocomplete="new-password" required></label>
      <button type="submit">Save password</button>
    </form>
  </section>
  <section class="panel" id="plans-pane"></section>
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
        <div class="do" id="goal-list" aria-label="Focus"></div>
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
