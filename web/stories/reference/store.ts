import { type InjectionKey, inject, reactive } from "vue";
import {
  applyTheme,
  DEFAULT_THEME,
  type ThemeId,
} from "../../src/design/tokens.ts";
import { logEntries, plansFor, tracksFor, trayGoals } from "./fixtures.ts";
import {
  type CalendarTrack,
  type GoalFixture,
  type GoalState,
  type LogEntry,
  type ModalId,
  nextState,
  type PlanFixture,
  type PlanVisibility,
  type ScenarioId,
  type StoryLayout,
  type Surface,
  scenarioRoot,
  type ToastState,
  type TrackFixture,
  ticksFor,
} from "./model.ts";

export type ReferenceSnapshot = {
  surface: Surface;
  reviewFrom: Surface;
  plans: ReadonlyArray<PlanFixture>;
  goals: ReadonlyArray<GoalFixture>;
  logs: ReadonlyArray<LogEntry>;
};

export type ReferenceStore = {
  layout: StoryLayout;
  scenario: ScenarioId;
  surface: Surface;
  reviewFrom: Surface;
  plansOpen: boolean;
  markOpen: boolean;
  plans: PlanFixture[];
  goals: GoalFixture[];
  logs: LogEntry[];
  query: string;
  plusOpen: boolean;
  beaconPlus: boolean;
  beaconCalendar: boolean;
  trayOpen: boolean;
  logOpen: boolean;
  chronoPeek: number;
  leftDrawer: boolean;
  rightDrawer: boolean;
  modal: ModalId;
  selectedGoalId: string;
  selectedCycleId: string;
  toast: ToastState | null;
  offlineQueued: number;
  bannerOpen: boolean;
  undoStack: ReferenceSnapshot[];
  redoStack: ReferenceSnapshot[];
  tracks: ReadonlyArray<TrackFixture>;
};

export const REFERENCE_STORE_KEY: InjectionKey<ReferenceStore> =
  Symbol("reference-store");

function clonePlans(plans: ReadonlyArray<PlanFixture>): PlanFixture[] {
  return plans.map((plan) => ({ ...plan }));
}

function cloneGoals(goals: ReadonlyArray<GoalFixture>): GoalFixture[] {
  return goals.map((goal) => ({ ...goal }));
}

function cloneLogs(logs: ReadonlyArray<LogEntry>): LogEntry[] {
  return logs.map((entry) => ({ ...entry }));
}

function snapshotOf(store: ReferenceStore): ReferenceSnapshot {
  return {
    surface: store.surface,
    reviewFrom: store.reviewFrom,
    plans: clonePlans(store.plans),
    goals: cloneGoals(store.goals),
    logs: cloneLogs(store.logs),
  };
}

function applySnapshot(
  store: ReferenceStore,
  snapshot: ReferenceSnapshot,
): void {
  store.surface = snapshot.surface;
  store.reviewFrom = snapshot.reviewFrom;
  store.plans = clonePlans(snapshot.plans);
  store.goals = cloneGoals(snapshot.goals);
  store.logs = cloneLogs(snapshot.logs);
}

export function createReferenceStore(layout: StoryLayout): ReferenceStore {
  const root = scenarioRoot(layout.scenario);
  const emptyFocus = root === "s09";
  const store = reactive<ReferenceStore>({
    layout,
    scenario: layout.scenario,
    surface:
      root === "s04" || root === "s05" || root === "s09"
        ? "focus"
        : root === "s08"
          ? "review"
          : "calendar",
    reviewFrom: "focus",
    plansOpen: false,
    markOpen: layout.markMenuOpen,
    plans: clonePlans(plansFor(layout.scenario)),
    goals: cloneGoals(trayGoals(layout.scenario)),
    logs: emptyFocus ? [] : cloneLogs(logEntries()),
    query: "",
    plusOpen: root === "s03",
    beaconPlus: root === "s01",
    beaconCalendar: emptyFocus,
    trayOpen:
      layout.mobile && scenarioRoot(layout.scenario) !== "s06"
        ? false
        : layout.trayOpen,
    logOpen: !layout.mobile && (root === "s04" || root === "s09"),
    chronoPeek: 0,
    leftDrawer: false,
    rightDrawer: false,
    modal: layout.modal,
    selectedGoalId: "g3",
    selectedCycleId: "w52",
    toast: null,
    offlineQueued: root === "s10" ? 2 : 0,
    bannerOpen: root === "s10",
    undoStack: [],
    redoStack: [],
    tracks: tracksFor(layout.scenario),
  });
  return store;
}

export function useReferenceStore(): ReferenceStore {
  const store = inject(REFERENCE_STORE_KEY);
  if (store === undefined) {
    throw new Error("Reference store is missing");
  }
  return store;
}

export function pushHistory(store: ReferenceStore): void {
  store.undoStack.push(snapshotOf(store));
  store.redoStack = [];
}

export function undo(store: ReferenceStore): void {
  const previous = store.undoStack.pop();
  if (previous === undefined) return;
  store.redoStack.push(snapshotOf(store));
  applySnapshot(store, previous);
}

export function redo(store: ReferenceStore): void {
  const next = store.redoStack.pop();
  if (next === undefined) return;
  store.undoStack.push(snapshotOf(store));
  applySnapshot(store, next);
}

export function setPlanVisibility(
  store: ReferenceStore,
  planId: string,
  visibility: PlanVisibility,
): void {
  pushHistory(store);
  store.plans = store.plans.map((plan) =>
    plan.id === planId ? { ...plan, visibility } : plan,
  );
}

export function cycleGoalState(store: ReferenceStore, goalId: string): void {
  pushHistory(store);
  store.goals = store.goals.map((goal) =>
    goal.id === goalId ? { ...goal, state: nextState(goal.state) } : goal,
  );
}

export function deleteGoal(store: ReferenceStore, goalId: string): void {
  const goal = store.goals.find((entry) => entry.id === goalId);
  if (goal === undefined) return;
  pushHistory(store);
  store.goals = store.goals.filter((entry) => entry.id !== goalId);
  store.modal = "none";
  store.toast = { message: `Deleted "${goal.title}"`, undoLabel: "Undo" };
}

export function confirmDeletePlan(store: ReferenceStore): void {
  pushHistory(store);
  store.plans = store.plans.filter((plan) => plan.id !== "my-plan");
  store.modal = "none";
  store.toast = { message: 'Deleted "My Plan"', undoLabel: "Undo" };
}

export function applyStoreTheme(theme: ThemeId): void {
  applyTheme(document.documentElement, theme);
}

export function readDocumentTheme(): ThemeId {
  const value = document.documentElement.getAttribute("data-theme");
  if (value === "bamboo" || value === "cobalt" || value === "peacock") {
    return value;
  }
  return DEFAULT_THEME;
}

export function visibleGoals(store: ReferenceStore): GoalFixture[] {
  const query = store.query.trim().toLowerCase();
  if (query.length === 0) {
    return store.goals.filter((goal) => goal.id !== "g7");
  }
  return store.goals.filter(
    (goal) => goal.id !== "g7" && goal.title.toLowerCase().includes(query),
  );
}

export function selectedGoal(store: ReferenceStore): GoalFixture | null {
  const match = store.goals.find((goal) => goal.id === store.selectedGoalId);
  if (match === undefined) return null;
  return match;
}

export function planForTrack(
  store: ReferenceStore,
  track: TrackFixture,
): PlanFixture | null {
  const match = store.plans.find((plan) => plan.id === track.planId);
  if (match === undefined) return null;
  return match;
}

export function filteredTracks(store: ReferenceStore): TrackFixture[] {
  return store.tracks.filter((track) => {
    const plan = planForTrack(store, track);
    if (plan === null) return false;
    return plan.visibility !== "hide";
  });
}

export function calendarTracks(store: ReferenceStore): CalendarTrack[] {
  return filteredTracks(store).map((track) => {
    const plan = planForTrack(store, track);
    return {
      id: track.id,
      planId: track.planId,
      label: track.label,
      scale: track.scale,
      cadence: track.cadence,
      cycles: track.cycles,
      accent: plan === null ? "teal" : plan.accent,
      visibility: plan === null ? "show" : plan.visibility,
      ticks: ticksFor(track.cadence),
    };
  });
}

export function trayGoalsVisible(store: ReferenceStore): GoalFixture[] {
  return visibleGoals(store);
}

export function setGoalField(
  store: ReferenceStore,
  goalId: string,
  field: "title" | "description" | "outcome",
  value: string,
): void {
  pushHistory(store);
  store.goals = store.goals.map((goal) =>
    goal.id === goalId ? { ...goal, [field]: value } : goal,
  );
}

export function addLog(store: ReferenceStore, body: string): void {
  if (body.trim().length === 0) return;
  pushHistory(store);
  store.logs.push({
    id: `l${store.logs.length + 1}`,
    stamp: "W52 · now",
    body: body.trim(),
  });
}

export function deleteLog(store: ReferenceStore, logId: string): void {
  pushHistory(store);
  store.logs = store.logs.filter((entry) => entry.id !== logId);
}

export function setGoalState(
  store: ReferenceStore,
  goalId: string,
  state: GoalState,
): void {
  pushHistory(store);
  store.goals = store.goals.map((goal) =>
    goal.id === goalId ? { ...goal, state } : goal,
  );
}
