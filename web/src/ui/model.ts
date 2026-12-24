import { type ComputedRef, computed, type Ref, ref } from "vue";
import { planAccentOverride } from "../design/plan-accent.ts";
import type { PlanAccentId } from "../design/tokens.ts";
import {
  boardHasNoCycles,
  emptyTracksBesidePopulated,
} from "../domain/board-empty.ts";
import type { DependencyEdge } from "../domain/dependencies.ts";
import { type DoExperiments, initialDoExperiments } from "../domain/do.ts";
import { reviewableCycles } from "../domain/focus.ts";
import type { GoalRecord } from "../domain/goals.ts";
import type { ParentLink } from "../domain/parents.ts";
import type { PlanRecord } from "../domain/plans.ts";
import {
  emptyReviewPlanNotes,
  finishedCycleIds,
  type ReviewPlanNotes,
} from "../domain/review.ts";
import type { DueRow, SchedulePlacement } from "../domain/schedule.ts";
import type { WireTrackRow } from "../domain/tracks.ts";
import { UndoStack } from "../domain/undo.ts";
import {
  browserFocusStorage,
  loadFocusOpen,
  saveFocusOpen,
} from "../persist/focus.ts";
import {
  browserPlanAccentStorage,
  loadPlanAccent,
} from "../persist/plan-accent.ts";
import type { BoardPaintInput } from "../scene/board.ts";
import { matchingGoalIds } from "../scene/tray-layout.ts";
import type { NoticeTone, PlanPhase } from "./contract.ts";
import { cyclePlaceLabel } from "./labels.ts";

export type GoalEditTarget =
  | { readonly kind: "create" }
  | { readonly kind: "edit"; readonly goal: string };

export type UiModel = {
  readonly mode: Ref<"boot" | "auth" | "workspace">;
  readonly retryVisible: Ref<boolean>;
  readonly noticeText: Ref<string>;
  readonly noticeTone: Ref<NoticeTone>;
  readonly noticeUndo: Ref<boolean>;
  readonly who: Ref<string | null>;
  readonly verifiedEmail: Ref<string | null>;
  readonly authClearToken: Ref<number>;
  readonly settingsOpen: Ref<boolean>;
  readonly plans: Ref<readonly PlanRecord[]>;
  readonly openPlanId: Ref<string | null>;
  readonly plansVersion: Ref<number | null>;
  readonly plan: Ref<PlanRecord | null>;
  readonly planPhase: Ref<PlanPhase | null>;
  readonly backlogVersion: Ref<number | null>;
  readonly queuedWrites: Ref<number>;
  readonly queuedGoals: Ref<ReadonlySet<string>>;
  readonly planAccents: Ref<ReadonlyMap<string, PlanAccentId>>;
  readonly focusOpen: Ref<boolean>;
  readonly reviewCycle: Ref<string | null>;
  readonly reviewNotes: Ref<ReviewPlanNotes>;
  readonly selectedGoal: Ref<string | null>;
  readonly goalEdit: Ref<GoalEditTarget | null>;
  readonly searchQuery: Ref<string>;
  readonly searchFocusIndex: Ref<number>;
  readonly experiments: Ref<DoExperiments>;
  readonly goals: Ref<ReadonlyMap<string, GoalRecord>>;
  readonly blocks: Ref<readonly DependencyEdge[]>;
  readonly parents: Ref<readonly ParentLink[]>;
  readonly tracks: Ref<readonly WireTrackRow[]>;
  readonly schedule: Ref<readonly SchedulePlacement[]>;
  readonly dues: Ref<readonly DueRow[]>;
  readonly timeZone: Ref<string | null>;
  readonly boardPaint: ComputedRef<BoardPaintInput | null>;
  readonly planReady: ComputedRef<boolean>;
  readonly showBoardEmpty: ComputedRef<boolean>;
  readonly showEmptyTrackHints: ComputedRef<boolean>;
  readonly emptyTracks: ComputedRef<readonly WireTrackRow[]>;
  readonly boardEmptyCopy: ComputedRef<string>;
  readonly reviewHeading: ComputedRef<string>;
  readonly finishedCycles: ComputedRef<ReadonlySet<string>>;
  readonly goalCount: ComputedRef<number>;
  readonly searchMatches: ComputedRef<readonly string[]>;
  readonly searchFocusGoal: ComputedRef<string | null>;
  readonly undoStack: UndoStack;
  readonly canUndo: ComputedRef<boolean>;
  readonly canRedo: ComputedRef<boolean>;
  setOpenPlan(plan: PlanRecord | null, phase: PlanPhase | null): void;
  setFocusOpen(open: boolean): void;
  toggleFocus(): void;
  openReview(cycle: string): void;
  closeReview(): void;
  openGoalEdit(goal: string | null): void;
  closeGoalEdit(): void;
  setSearchQuery(query: string): void;
  hydratePlanAccents(listed: readonly PlanRecord[]): void;
  setPlanAccent(plan: string, accent: PlanAccentId): void;
  clearPlanAccents(): void;
  undo(): void;
  redo(): void;
  clearUndoHistory(): void;
  flashUndoHint(label: string): void;
  flashInfo(text: string): void;
  clearNotice(): void;
};

export function createUiModel(): UiModel {
  const mode = ref<"boot" | "auth" | "workspace">("boot");
  const retryVisible = ref(false);
  const noticeText = ref("");
  const noticeTone = ref<NoticeTone>("clear");
  const noticeUndo = ref(false);
  const who = ref<string | null>(null);
  const verifiedEmail = ref<string | null>(null);
  const authClearToken = ref(0);
  const settingsOpen = ref(false);
  const plans = ref<readonly PlanRecord[]>([]);
  const openPlanId = ref<string | null>(null);
  const plansVersion = ref<number | null>(null);
  const plan = ref<PlanRecord | null>(null);
  const planPhase = ref<PlanPhase | null>(null);
  const backlogVersion = ref<number | null>(null);
  const queuedWrites = ref(0);
  const queuedGoals = ref<ReadonlySet<string>>(new Set());
  const planAccents = ref<ReadonlyMap<string, PlanAccentId>>(new Map());
  const focusOpen = ref(false);
  const reviewCycle = ref<string | null>(null);
  const reviewNotes = ref<ReviewPlanNotes>(emptyReviewPlanNotes());
  const selectedGoal = ref<string | null>(null);
  const goalEdit = ref<GoalEditTarget | null>(null);
  const searchQuery = ref("");
  const searchFocusIndex = ref(0);
  const experiments = ref<DoExperiments>(initialDoExperiments());
  const goals = ref<ReadonlyMap<string, GoalRecord>>(new Map());
  const blocks = ref<readonly DependencyEdge[]>([]);
  const parents = ref<readonly ParentLink[]>([]);
  const tracks = ref<readonly WireTrackRow[]>([]);
  const schedule = ref<readonly SchedulePlacement[]>([]);
  const dues = ref<readonly DueRow[]>([]);
  const timeZone = ref<string | null>(null);
  const undoStack = new UndoStack();
  const undoEpoch = ref(0);
  let hintTimer: ReturnType<typeof setTimeout> | null = null;

  undoStack.subscribe(() => {
    undoEpoch.value += 1;
  });

  const canUndo = computed(() => {
    void undoEpoch.value;
    return undoStack.canUndo();
  });

  const canRedo = computed(() => {
    void undoEpoch.value;
    return undoStack.canRedo();
  });

  const planReady = computed(
    () => plan.value !== null && planPhase.value === "ready",
  );

  const goalCount = computed(() => goals.value.size);

  const searchMatches = computed((): readonly string[] =>
    matchingGoalIds({
      goals: goals.value,
      schedule: schedule.value,
      query: searchQuery.value,
    }),
  );

  const searchFocusGoal = computed((): string | null => {
    const matches = searchMatches.value;
    if (matches.length === 0) return null;
    const index =
      ((searchFocusIndex.value % matches.length) + matches.length) %
      matches.length;
    const goal = matches[index];
    return goal === undefined ? null : goal;
  });

  const finishedCycles = computed(
    (): ReadonlySet<string> => finishedCycleIds(reviewNotes.value),
  );

  const boardPaint = computed((): BoardPaintInput | null => {
    const zone = timeZone.value;
    if (!planReady.value || zone === null) return null;
    const reviewable = new Set(
      reviewableCycles({
        tracks: tracks.value,
        schedule: schedule.value,
        goals: goals.value,
        nowMs: Date.now(),
        finishedCycles: finishedCycles.value,
      }).map((entry) => entry.cycle),
    );
    const openPlan = plan.value;
    if (openPlan === null) return null;
    return {
      planId: openPlan.plan,
      planAccent: planAccentOverride(openPlan.plan, planAccents.value),
      goals: goals.value,
      blocks: blocks.value,
      parents: parents.value,
      tracks: tracks.value,
      schedule: schedule.value,
      dues: dues.value,
      timeZone: zone,
      nowMs: Date.now(),
      searchQuery: searchQuery.value,
      searchFocusGoal: searchFocusGoal.value,
      selectedGoal: selectedGoal.value,
      reviewableCycles: reviewable,
    };
  });

  const showBoardEmpty = computed((): boolean => {
    if (!planReady.value || focusOpen.value) return false;
    return boardHasNoCycles(tracks.value);
  });

  const emptyTracks = computed((): readonly WireTrackRow[] =>
    tracks.value.filter((row) => row.cycles.length === 0),
  );

  const showEmptyTrackHints = computed(
    () =>
      planReady.value &&
      !focusOpen.value &&
      emptyTracksBesidePopulated(tracks.value),
  );

  const boardEmptyCopy = computed((): string => {
    if (tracks.value.length === 0) return "No tracks on this calendar yet.";
    return "No cycles on this track yet.";
  });

  const reviewHeading = computed((): string => {
    const cycle = reviewCycle.value;
    if (cycle === null) return "Review";
    const zone = timeZone.value;
    if (zone === null) return "Review";
    return `Review · ${cyclePlaceLabel({
      tracks: tracks.value,
      cycle,
      timeZone: zone,
    })}`;
  });

  function setOpenPlan(next: PlanRecord | null, phase: PlanPhase | null): void {
    const previousId = plan.value?.plan ?? null;
    const nextId = next?.plan ?? null;
    if (previousId !== nextId) undoStack.clear();
    plan.value = next;
    planPhase.value = phase;
    if (next === null) {
      focusOpen.value = false;
      reviewCycle.value = null;
      reviewNotes.value = emptyReviewPlanNotes();
      selectedGoal.value = null;
      goalEdit.value = null;
      searchQuery.value = "";
      searchFocusIndex.value = 0;
      goals.value = new Map();
      blocks.value = [];
      parents.value = [];
      tracks.value = [];
      schedule.value = [];
      dues.value = [];
      timeZone.value = null;
      return;
    }
    focusOpen.value = loadFocusOpen(next.plan, browserFocusStorage());
  }

  function setFocusOpen(open: boolean): void {
    focusOpen.value = open;
    const openId = plan.value?.plan;
    if (openId !== undefined) {
      saveFocusOpen(openId, open, browserFocusStorage());
    }
    if (open) {
      goalEdit.value = null;
    }
  }

  function toggleFocus(): void {
    setFocusOpen(!focusOpen.value);
  }

  function openReview(cycle: string): void {
    reviewCycle.value = cycle;
  }

  function closeReview(): void {
    reviewCycle.value = null;
  }

  function openGoalEdit(goal: string | null): void {
    if (goal === null) {
      goalEdit.value = { kind: "create" };
      selectedGoal.value = null;
      return;
    }
    goalEdit.value = { kind: "edit", goal };
    selectedGoal.value = goal;
  }

  function closeGoalEdit(): void {
    goalEdit.value = null;
  }

  function hydratePlanAccents(listed: readonly PlanRecord[]): void {
    const storage = browserPlanAccentStorage();
    const next = new Map<string, PlanAccentId>();
    for (const row of listed) {
      const loaded = loadPlanAccent(row.plan, storage);
      if (loaded !== null) next.set(row.plan, loaded);
    }
    planAccents.value = next;
  }

  function setPlanAccent(planId: string, accent: PlanAccentId): void {
    const next = new Map(planAccents.value);
    next.set(planId, accent);
    planAccents.value = next;
  }

  function clearPlanAccents(): void {
    if (planAccents.value.size === 0) return;
    planAccents.value = new Map();
  }

  function setSearchQuery(query: string): void {
    searchQuery.value = query;
    searchFocusIndex.value = 0;
  }

  function undo(): void {
    undoStack.undo();
    if (noticeUndo.value) clearNotice();
  }

  function redo(): void {
    undoStack.redo();
  }

  function clearUndoHistory(): void {
    undoStack.clear();
  }

  function clearNotice(): void {
    noticeText.value = "";
    noticeTone.value = "clear";
    noticeUndo.value = false;
  }

  function flashUndoHint(label: string): void {
    noticeText.value = label;
    noticeTone.value = "info";
    noticeUndo.value = true;
    if (hintTimer !== null) clearTimeout(hintTimer);
    hintTimer = setTimeout(() => {
      hintTimer = null;
      if (noticeUndo.value && noticeText.value === label) {
        clearNotice();
      }
    }, 2800);
  }

  function flashInfo(text: string): void {
    noticeText.value = text;
    noticeTone.value = "info";
    noticeUndo.value = false;
    if (hintTimer !== null) clearTimeout(hintTimer);
    hintTimer = setTimeout(() => {
      hintTimer = null;
      if (!noticeUndo.value && noticeText.value === text) {
        clearNotice();
      }
    }, 2800);
  }

  return {
    mode,
    retryVisible,
    noticeText,
    noticeTone,
    noticeUndo,
    who,
    verifiedEmail,
    authClearToken,
    settingsOpen,
    plans,
    openPlanId,
    plansVersion,
    plan,
    planPhase,
    backlogVersion,
    queuedWrites,
    queuedGoals,
    planAccents,
    focusOpen,
    reviewCycle,
    reviewNotes,
    selectedGoal,
    goalEdit,
    searchQuery,
    searchFocusIndex,
    experiments,
    goals,
    blocks,
    parents,
    tracks,
    schedule,
    dues,
    timeZone,
    boardPaint,
    planReady,
    showBoardEmpty,
    showEmptyTrackHints,
    emptyTracks,
    boardEmptyCopy,
    reviewHeading,
    finishedCycles,
    goalCount,
    searchMatches,
    searchFocusGoal,
    undoStack,
    canUndo,
    canRedo,
    setOpenPlan,
    setFocusOpen,
    toggleFocus,
    openReview,
    closeReview,
    openGoalEdit,
    closeGoalEdit,
    setSearchQuery,
    hydratePlanAccents,
    setPlanAccent,
    clearPlanAccents,
    undo,
    redo,
    clearUndoHistory,
    flashUndoHint,
    flashInfo,
    clearNotice,
  };
}
