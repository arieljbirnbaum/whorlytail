import { type DependencyEdge, goalIsBlocked } from "../domain/dependencies.ts";
import {
  bandKey,
  bandOrders,
  type DoingBandId,
  type DoingExperiments,
  type DoingPlacement,
  detailBudgetScales,
  finishedParentPlacements,
  initialDoingExperiments,
  layoutDoing,
  pastWindows,
} from "../domain/doing.ts";
import {
  type GoalRecord,
  type GoalState,
  type GoalStateMap,
  isGoalState,
} from "../domain/goals.ts";
import type { ParentLink } from "../domain/parents.ts";
import type { DueRow, SchedulePlacement } from "../domain/schedule.ts";
import type { WireTrackRow } from "../domain/tracks.ts";

export type DoingGoalActions = {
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
};

export type DoingPaintInput = {
  readonly goals: ReadonlyMap<string, GoalRecord>;
  readonly blocks: readonly DependencyEdge[];
  readonly parents: readonly ParentLink[];
  readonly tracks: readonly WireTrackRow[];
  readonly schedule: readonly SchedulePlacement[];
  readonly dues: readonly DueRow[];
  readonly timeZone: string;
};

const rowHeightPx = 72;
const shortPastCount = 5;

export class DoingScreenView {
  private readonly rows = new Map<string, HTMLElement>();
  private readonly records = new Map<string, GoalRecord>();
  private readonly bandNodes = new Map<string, HTMLElement>();
  private actions: DoingGoalActions | null = null;
  private plan: string | null = null;
  private experiments: DoingExperiments = initialDoingExperiments();
  private expandedBandKeys = new Set<string>();
  private lastPaint: DoingPaintInput | null = null;
  private readonly nowAnchor: HTMLElement;
  private readonly experimentsPanel: HTMLElement;
  private readonly empty: HTMLElement;

  constructor(
    private readonly root: HTMLElement,
    empty: HTMLElement,
    nowAnchor: HTMLElement,
    experimentsPanel: HTMLElement,
  ) {
    this.empty = empty;
    this.nowAnchor = nowAnchor;
    this.experimentsPanel = experimentsPanel;
    this.buildExperimentsPanel();
    window.addEventListener("resize", () => {
      if (this.lastPaint !== null) this.paint(this.lastPaint);
    });
  }

  bind(actions: DoingGoalActions): void {
    this.actions = actions;
  }

  setPlan(plan: string | null): void {
    this.plan = plan;
  }

  paint(input: DoingPaintInput): void {
    this.lastPaint = input;
    const layout = layoutDoing({
      goals: input.goals,
      blocks: input.blocks,
      parents: input.parents,
      tracks: input.tracks,
      schedule: input.schedule,
      dues: input.dues,
      nowMs: Date.now(),
      timeZone: input.timeZone,
      viewportHeightPx: window.innerHeight,
      rowHeightPx,
      shortPastCount,
      experiments: this.experiments,
      expandedBandKeys: this.expandedBandKeys,
    });

    const states = goalStateMap(input.goals);
    const seenGoals = new Set<string>();
    const seenBands = new Set<string>();
    const pastSections: HTMLElement[] = [];
    const futureSections: HTMLElement[] = [];

    if (input.goals.size === 0) {
      this.nowAnchor.setAttribute("hidden", "");
      for (const section of this.bandNodes.values()) section.remove();
      this.bandNodes.clear();
      for (const [id, row] of this.rows) {
        row.remove();
        this.rows.delete(id);
        this.records.delete(id);
      }
      setHidden(this.empty, false);
      this.root.replaceChildren(this.nowAnchor);
      return;
    }

    this.nowAnchor.removeAttribute("hidden");

    for (const bandView of layout.bands) {
      const key = bandKey(bandView.band);
      seenBands.add(key);
      const section = this.ensureBand(bandView.band, key);
      const rowsHost = requiredChild(section, ".doing-rows");
      const signpost = requiredChild(section, ".doing-signpost");
      writeBandHeading(section, bandView.band, layout.currentCycles.length);
      if (bandView.band.kind === "past") pastSections.push(section);
      else futureSections.push(section);

      const shownIds = new Set(bandView.shown.map((item) => item.goal));
      for (const child of [...rowsHost.children]) {
        if (!(child instanceof HTMLElement)) continue;
        const goalId = child.dataset.goal;
        if (goalId === undefined || shownIds.has(goalId)) continue;
        child.remove();
      }

      let previousRow: HTMLElement | null = null;
      for (const placement of bandView.shown) {
        const record = input.goals.get(placement.goal);
        if (record === undefined) continue;
        seenGoals.add(placement.goal);
        const row = this.ensureRow(record);
        writeGoal(row, record);
        writeRequirements(
          row,
          placement.goal,
          input.goals,
          input.blocks,
          this.plan,
          this.actions,
        );
        writeParent(row, placement.goal, input.goals, input.parents);
        writePlacement(row, placement);
        if (goalIsBlocked(placement.goal, input.blocks, states))
          row.dataset.blocked = "true";
        else delete row.dataset.blocked;
        const before: Element | null =
          previousRow === null
            ? rowsHost.firstElementChild
            : previousRow.nextElementSibling;
        if (before !== row) rowsHost.insertBefore(row, before);
        previousRow = row;
      }

      if (bandView.signpost === null) {
        signpost.setAttribute("hidden", "");
        signpost.textContent = "";
        signpost.onclick = null;
      } else {
        signpost.removeAttribute("hidden");
        signpost.textContent = bandView.signpost.label;
        signpost.onclick = () => {
          this.expandedBandKeys.add(key);
          if (this.lastPaint !== null) this.paint(this.lastPaint);
        };
      }
    }

    for (const [key, section] of this.bandNodes) {
      if (seenBands.has(key)) continue;
      section.remove();
      this.bandNodes.delete(key);
    }

    for (const [id, row] of this.rows) {
      if (seenGoals.has(id)) continue;
      row.remove();
      this.rows.delete(id);
      this.records.delete(id);
    }

    this.root.replaceChildren(
      ...pastSections,
      this.nowAnchor,
      ...futureSections,
    );
    setHidden(this.empty, input.goals.size > 0);
  }

  private ensureBand(_band: DoingBandId, key: string): HTMLElement {
    const existing = this.bandNodes.get(key);
    if (existing !== undefined) return existing;
    const section = document.createElement("section");
    section.className = "doing-band";
    section.dataset.band = key;
    const heading = document.createElement("h3");
    heading.className = "doing-band-title";
    const rows = document.createElement("div");
    rows.className = "doing-rows";
    const signpost = document.createElement("button");
    signpost.type = "button";
    signpost.className = "doing-signpost";
    signpost.setAttribute("hidden", "");
    section.append(heading, rows, signpost);
    this.bandNodes.set(key, section);
    return section;
  }

  private ensureRow(record: GoalRecord): HTMLElement {
    let row = this.rows.get(record.id);
    if (row !== undefined) {
      if (this.records.get(record.id) !== record) {
        writeGoal(row, record);
        this.records.set(record.id, record);
      }
      return row;
    }
    row = this.createRow(record);
    this.rows.set(record.id, row);
    this.records.set(record.id, record);
    return row;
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
    const markers = document.createElement("p");
    markers.className = "goal-markers";
    markers.setAttribute("hidden", "");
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
      markers,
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

  private buildExperimentsPanel(): void {
    const title = document.createElement("h3");
    title.textContent = "Experiments";
    const form = document.createElement("form");
    form.className = "experiments-form";
    form.setAttribute("aria-label", "Doing experiments");
    form.append(
      experimentSelect(
        "Detail budget",
        "detailBudget",
        detailBudgetScales,
        this.experiments.detailBudget,
        (value) => {
          if (!isDetailBudget(value)) return;
          this.experiments = { ...this.experiments, detailBudget: value };
          this.expandedBandKeys = new Set();
          if (this.lastPaint !== null) this.paint(this.lastPaint);
        },
      ),
      experimentSelect(
        "Past window",
        "pastWindow",
        pastWindows,
        this.experiments.pastWindow,
        (value) => {
          if (!isPastWindow(value)) return;
          this.experiments = { ...this.experiments, pastWindow: value };
          this.expandedBandKeys = new Set();
          if (this.lastPaint !== null) this.paint(this.lastPaint);
        },
      ),
      experimentSelect(
        "Finished parent",
        "finishedParent",
        finishedParentPlacements,
        this.experiments.finishedParent,
        (value) => {
          if (!isFinishedParent(value)) return;
          this.experiments = { ...this.experiments, finishedParent: value };
          this.expandedBandKeys = new Set();
          if (this.lastPaint !== null) this.paint(this.lastPaint);
        },
      ),
      experimentSelect(
        "Band order",
        "bandOrder",
        bandOrders,
        this.experiments.bandOrder,
        (value) => {
          if (!isBandOrder(value)) return;
          this.experiments = { ...this.experiments, bandOrder: value };
          this.expandedBandKeys = new Set();
          if (this.lastPaint !== null) this.paint(this.lastPaint);
        },
      ),
    );
    this.experimentsPanel.replaceChildren(title, form);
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

function writeBandHeading(
  section: HTMLElement,
  band: DoingBandId,
  currentCycleCount: number,
): void {
  const heading = section.querySelector(".doing-band-title");
  if (!(heading instanceof HTMLElement)) return;
  if (band.kind === "past") heading.textContent = "Past";
  else if (band.kind === "now") {
    heading.textContent =
      currentCycleCount === 0
        ? "Now"
        : `Now · ${String(currentCycleCount)} current cycle${currentCycleCount === 1 ? "" : "s"}`;
  } else if (band.kind === "next") heading.textContent = "Next";
  else heading.textContent = `Further · depth ${String(band.depth)}`;
}

function writePlacement(row: HTMLElement, placement: DoingPlacement): void {
  row.dataset.band = bandKey(placement.band);
  row.dataset.prominence = placement.prominence;
  row.dataset.rowKind = placement.rowKind;
  if (placement.overdue) row.dataset.overdue = "true";
  else delete row.dataset.overdue;
  if (placement.inCurrentCycle) row.dataset.currentCycle = "true";
  else delete row.dataset.currentCycle;

  const markers = row.querySelector(".goal-markers");
  if (!(markers instanceof HTMLElement)) return;
  const bits: string[] = [];
  if (placement.inCurrentCycle) bits.push("Current cycle");
  if (placement.overdue) bits.push("Overdue");
  if (placement.rowKind === "closeOut") bits.push("Close-out");
  if (placement.rowKind === "inProgressBlocked")
    bits.push("Still requires unfinished work");
  if (placement.rowKind === "actionableInNext")
    bits.push("Could be acted on now");
  if (placement.prominence === "quiet" && placement.band.kind === "now")
    bits.push("Outside current cycle");
  markers.textContent = bits.join(" · ");
  setHidden(markers, bits.length === 0);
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
  actions: DoingGoalActions | null,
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

function experimentSelect(
  labelText: string,
  name: string,
  values: readonly string[],
  selected: string,
  onChange: (value: string) => void,
): HTMLLabelElement {
  const label = document.createElement("label");
  label.append(document.createTextNode(labelText));
  const select = document.createElement("select");
  select.name = name;
  for (const value of values) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = value;
    select.append(option);
  }
  select.value = selected;
  select.addEventListener("change", () => {
    onChange(select.value);
  });
  label.append(select);
  return label;
}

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

function setHidden(element: HTMLElement, hidden: boolean): void {
  if (hidden) element.setAttribute("hidden", "");
  else element.removeAttribute("hidden");
}

function requiredChild(root: ParentNode, selector: string): HTMLElement {
  const found = root.querySelector(selector);
  if (!(found instanceof HTMLElement)) throw new Error(`missing ${selector}`);
  return found;
}

function isDetailBudget(
  value: string,
): value is DoingExperiments["detailBudget"] {
  return (detailBudgetScales as readonly string[]).includes(value);
}

function isPastWindow(value: string): value is DoingExperiments["pastWindow"] {
  return (pastWindows as readonly string[]).includes(value);
}

function isFinishedParent(
  value: string,
): value is DoingExperiments["finishedParent"] {
  return (finishedParentPlacements as readonly string[]).includes(value);
}

function isBandOrder(value: string): value is DoingExperiments["bandOrder"] {
  return (bandOrders as readonly string[]).includes(value);
}
