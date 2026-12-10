import { type DependencyEdge, goalIsBlocked } from "./domain/dependencies.ts";
import {
  type GoalRecord,
  type GoalState,
  type GoalStateMap,
  isGoalState,
} from "./domain/goals.ts";
import type { ParentLink } from "./domain/parents.ts";
import type { PlanRecord } from "./domain/plans.ts";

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
  const planSaving = requiredElement(root, "plan-saving", HTMLElement);
  const planLoading = requiredElement(root, "plan-loading", HTMLElement);
  const goalForm = requiredElement(root, "goal-form", HTMLFormElement);
  const goalList = requiredElement(root, "goal-list", HTMLElement);
  const goalEmpty = requiredElement(root, "goal-empty", HTMLElement);
  const plans = new PlanListView(planList, planEmpty);
  const goals = new GoalListView(goalList, goalEmpty);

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
      plans.bind(actions);
      goals.bind(actions);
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
        return;
      }
      planDetail.removeAttribute("hidden");
      planDetail.dataset.plan = plan.plan;
      goals.setPlan(plan.plan);
      planHeading.textContent = plan.name;
      setHidden(planSaving, phase !== "saving");
      setHidden(planLoading, phase !== "loading");
      setHidden(goalForm, phase !== "ready");
      setHidden(
        goalEmpty,
        phase === "saving" || goalList.childElementCount > 0,
      );
    },
    paintGoals(listed, blocks, parents) {
      goals.paint(listed, blocks, parents);
      const blocking =
        !planSaving.hasAttribute("hidden") ||
        !planLoading.hasAttribute("hidden");
      setHidden(goalEmpty, blocking || listed.size > 0);
    },
  };
  return view;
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

class GoalListView {
  private readonly rows = new Map<string, HTMLElement>();
  private readonly records = new Map<string, GoalRecord>();
  private actions: ViewActions | null = null;
  private plan: string | null = null;

  constructor(
    private readonly list: HTMLElement,
    private readonly empty: HTMLElement,
  ) {}

  bind(actions: ViewActions): void {
    this.actions = actions;
  }

  setPlan(plan: string | null): void {
    this.plan = plan;
  }

  paint(
    goals: ReadonlyMap<string, GoalRecord>,
    blocks: readonly DependencyEdge[],
    parents: readonly ParentLink[],
  ): void {
    const ordered = [...goals.keys()].sort();
    const states = goalStateMap(goals);
    const seen = new Set<string>();
    let previous: HTMLElement | null = null;
    for (const id of ordered) {
      const record = goals.get(id);
      if (record === undefined) continue;
      seen.add(id);
      let row = this.rows.get(id);
      if (row === undefined) {
        row = this.createRow(record);
        this.rows.set(id, row);
        this.records.set(id, record);
      } else if (this.records.get(id) !== record) {
        writeGoal(row, record);
        this.records.set(id, record);
      }
      writeRequirements(row, id, goals, blocks, this.plan, this.actions);
      writeParent(row, id, goals, parents);
      if (goalIsBlocked(id, blocks, states)) row.dataset.blocked = "true";
      else delete row.dataset.blocked;
      const next: Element | null =
        previous === null
          ? this.list.firstElementChild
          : previous.nextElementSibling;
      if (next !== row) this.list.insertBefore(row, next);
      previous = row;
    }
    for (const [id, row] of this.rows) {
      if (seen.has(id)) continue;
      row.remove();
      this.rows.delete(id);
      this.records.delete(id);
    }
    setHidden(this.empty, goals.size > 0);
  }

  private createRow(record: GoalRecord): HTMLElement {
    const article = document.createElement("article");
    article.className = "goal";
    article.dataset.goal = record.id;
    const title = labeledControl("Title", "input", "goal-title");
    const description = labeledControl(
      "Description",
      "textarea",
      "goal-description",
    );
    const stateLabel = document.createElement("label");
    stateLabel.append(document.createTextNode("State"));
    const state = document.createElement("select");
    state.className = "goal-state";
    for (const option of stateOptions) {
      const item = document.createElement("option");
      item.value = option.value;
      item.textContent = option.label;
      state.append(item);
    }
    stateLabel.append(state);
    const requirements = document.createElement("ul");
    requirements.className = "goal-requirements";
    requirements.setAttribute("aria-label", "Requirements");
    requirements.setAttribute("hidden", "");
    const required = labeledControl("Required goal", "select", "goal-required");
    const addRequirement = document.createElement("button");
    addRequirement.type = "button";
    addRequirement.textContent = "Add requirement";
    const parent = document.createElement("p");
    parent.className = "goal-parent";
    parent.setAttribute("hidden", "");
    const parentPick = labeledControl(
      "Parent goal",
      "select",
      "goal-parent-pick",
    );
    const setParent = document.createElement("button");
    setParent.type = "button";
    setParent.textContent = "Set parent";
    const unsetParent = document.createElement("button");
    unsetParent.type = "button";
    unsetParent.textContent = "Unset parent";
    unsetParent.setAttribute("hidden", "");
    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "Remove";
    article.append(
      title.label,
      description.label,
      stateLabel,
      requirements,
      required.label,
      addRequirement,
      parent,
      parentPick.label,
      setParent,
      unsetParent,
      remove,
    );
    writeGoal(article, record);
    const goalId = record.id;
    const publishText = () => {
      if (!article.isConnected) return;
      const plan = this.plan;
      if (plan === null) return;
      this.actions?.editGoal(
        plan,
        goalId,
        title.control.value,
        description.control.value,
      );
    };
    title.control.addEventListener("blur", publishText);
    description.control.addEventListener("blur", publishText);
    state.addEventListener("change", () => {
      if (!article.isConnected) return;
      const plan = this.plan;
      if (plan === null) return;
      if (!isGoalState(state.value)) return;
      this.actions?.setGoalState(plan, goalId, state.value);
    });
    addRequirement.addEventListener("click", () => {
      if (!article.isConnected) return;
      const plan = this.plan;
      if (plan === null) return;
      const blocker = required.control.value;
      if (blocker.length === 0) return;
      this.actions?.addRequirement(plan, blocker, goalId);
    });
    setParent.addEventListener("click", () => {
      if (!article.isConnected) return;
      const plan = this.plan;
      if (plan === null) return;
      const parentId = parentPick.control.value;
      if (parentId.length === 0) return;
      this.actions?.setParent(plan, goalId, parentId);
    });
    unsetParent.addEventListener("click", () => {
      if (!article.isConnected) return;
      const plan = this.plan;
      if (plan === null) return;
      this.actions?.unsetParent(plan, goalId);
    });
    remove.addEventListener("click", () => {
      const plan = this.plan;
      if (plan === null) return;
      this.actions?.removeGoal(plan, goalId);
    });
    return article;
  }
}

const stateOptions: readonly {
  readonly value: GoalState;
  readonly label: string;
}[] = [
  { value: "needsAction", label: "Needs action" },
  { value: "inProgress", label: "In progress" },
  { value: "completed", label: "Completed" },
  { value: "cancelled", label: "Cancelled" },
];

function labeledControl(
  text: string,
  tag: "input" | "textarea",
  className: string,
): {
  label: HTMLLabelElement;
  control: HTMLInputElement | HTMLTextAreaElement;
};
function labeledControl(
  text: string,
  tag: "select",
  className: string,
): {
  label: HTMLLabelElement;
  control: HTMLSelectElement;
};
function labeledControl(
  text: string,
  tag: "input" | "textarea" | "select",
  className: string,
): {
  label: HTMLLabelElement;
  control: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
} {
  const label = document.createElement("label");
  label.append(document.createTextNode(text));
  const control = document.createElement(tag);
  control.className = className;
  if (control instanceof HTMLInputElement) control.type = "text";
  label.append(control);
  return { label, control };
}

function writePlan(row: HTMLElement, plan: PlanRecord): void {
  const name = row.querySelector(".plan-name");
  const zone = row.querySelector(".plan-zone");
  if (name !== null) name.textContent = plan.name;
  if (zone !== null) zone.textContent = plan.effectiveTimeZone;
}

function writeGoal(row: HTMLElement, record: GoalRecord): void {
  const title = row.querySelector(".goal-title");
  const description = row.querySelector(".goal-description");
  const state = row.querySelector(".goal-state");
  if (title instanceof HTMLInputElement) writeValue(title, record.title);
  if (description instanceof HTMLTextAreaElement)
    writeValue(description, record.description);
  if (state instanceof HTMLSelectElement) writeValue(state, record.state);
}

function writeRequirements(
  row: HTMLElement,
  goalId: string,
  goals: ReadonlyMap<string, GoalRecord>,
  blocks: readonly DependencyEdge[],
  plan: string | null,
  actions: ViewActions | null,
): void {
  const list = row.querySelector(".goal-requirements");
  const pick = row.querySelector(".goal-required");
  if (!(list instanceof HTMLUListElement)) return;
  if (!(pick instanceof HTMLSelectElement)) return;

  const required = blocks.filter((edge) => edge.blocked === goalId);
  const requiredIds = new Set(required.map((edge) => edge.blocker));
  list.replaceChildren();
  for (const edge of required) {
    const item = document.createElement("li");
    item.className = "goal-requirement";
    const title = document.createElement("span");
    const blocker = goals.get(edge.blocker);
    title.textContent = blocker === undefined ? edge.blocker : blocker.title;
    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "Remove requirement";
    remove.addEventListener("click", () => {
      if (plan === null) return;
      actions?.removeRequirement(plan, edge.blocker, goalId);
    });
    item.append(title, remove);
    list.append(item);
  }
  setHidden(list, required.length === 0);

  const previous = pick.value;
  pick.replaceChildren();
  const candidates = [...goals.values()]
    .filter((goal) => goal.id !== goalId && !requiredIds.has(goal.id))
    .sort((left, right) => left.title.localeCompare(right.title));
  for (const goal of candidates) {
    const option = document.createElement("option");
    option.value = goal.id;
    option.textContent = goal.title;
    pick.append(option);
  }
  if (candidates.some((goal) => goal.id === previous)) pick.value = previous;
}

function writeParent(
  row: HTMLElement,
  goalId: string,
  goals: ReadonlyMap<string, GoalRecord>,
  parents: readonly ParentLink[],
): void {
  const summary = row.querySelector(".goal-parent");
  const pick = row.querySelector(".goal-parent-pick");
  const unset = [...row.querySelectorAll("button")].find(
    (button) => button.textContent === "Unset parent",
  );
  if (!(summary instanceof HTMLParagraphElement)) return;
  if (!(pick instanceof HTMLSelectElement)) return;
  if (!(unset instanceof HTMLButtonElement)) return;

  const link = parents.find((item) => item.child === goalId);
  if (link === undefined) {
    summary.textContent = "";
    summary.removeAttribute("data-parent");
    setHidden(summary, true);
    setHidden(unset, true);
  } else {
    const parentGoal = goals.get(link.parent);
    summary.textContent =
      parentGoal === undefined ? link.parent : `Parent: ${parentGoal.title}`;
    summary.dataset.parent = link.parent;
    setHidden(summary, false);
    setHidden(unset, false);
  }

  const previous = pick.value;
  pick.replaceChildren();
  const candidates = [...goals.values()]
    .filter((goal) => goal.id !== goalId)
    .sort((left, right) => left.title.localeCompare(right.title));
  for (const goal of candidates) {
    const option = document.createElement("option");
    option.value = goal.id;
    option.textContent = goal.title;
    pick.append(option);
  }
  if (link !== undefined && candidates.some((goal) => goal.id === link.parent))
    pick.value = link.parent;
  else if (candidates.some((goal) => goal.id === previous))
    pick.value = previous;
}

function goalStateMap(goals: ReadonlyMap<string, GoalRecord>): GoalStateMap {
  const states = new Map<string, GoalState>();
  for (const [id, record] of goals) states.set(id, record.state);
  return states;
}

function writeValue(
  element: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
  value: string,
): void {
  if (document.activeElement === element) return;
  if (element.value !== value) element.value = value;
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
  <section class="detail" id="plan-detail" hidden>
    <h2 id="plan-heading"></h2>
    <p class="saving" id="plan-saving" hidden>Saving this plan…</p>
    <p class="saving" id="plan-loading" hidden>Loading goals…</p>
    <form id="goal-form" aria-label="Add goal">
      <label>Title <input name="title"></label>
      <label>Description <textarea name="description"></textarea></label>
      <button type="submit">Add goal</button>
    </form>
    <p class="empty" id="goal-empty">No goals yet.</p>
    <div class="goal-list" id="goal-list"></div>
  </section>
</div>
`;
