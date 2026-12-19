import { type ComputedRef, computed, type Ref, ref } from "vue";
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
  cycleNotesOf,
  emptyReviewPlanNotes,
  finishedCycleIds,
  goalOutcomeOf,
  type ReviewPlanNotes,
  withAppendedRemark,
  withCycleOutcome,
  withFinishedCycle,
  withGoalOutcome,
  withRemarksPopped,
  withUnfinishedCycle,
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
  browserReviewStorage,
  loadReviewPlanNotes,
  saveReviewPlanNotes,
} from "../persist/review.ts";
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
  readonly firstGoalOpen: Ref<boolean>;
  readonly noticeText: Ref<string>;
  readonly noticeTone: Ref<NoticeTone>;
  readonly who: Ref<string | null>;
  readonly verifiedEmail: Ref<string | null>;
  readonly authClearToken: Ref<number>;
  readonly passwordOpen: Ref<boolean>;
  readonly settingsOpen: Ref<boolean>;
  readonly plans: Ref<readonly PlanRecord[]>;
  readonly openPlanId: Ref<string | null>;
  readonly plansVersion: Ref<number | null>;
  readonly plan: Ref<PlanRecord | null>;
  readonly planPhase: Ref<PlanPhase | null>;
  readonly backlogVersion: Ref<number | null>;
  readonly focusOpen: Ref<boolean>;
  readonly reviewCycle: Ref<string | null>;
  readonly reviewNotes: Ref<ReviewPlanNotes>;
  readonly selectedGoal: Ref<string | null>;
  readonly goalEdit: Ref<GoalEditTarget | null>;
  readonly trayDock: Ref<"top" | "bottom">;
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
  readonly emptyTrackTarget: ComputedRef<string | null>;
  readonly showBoardEmpty: ComputedRef<boolean>;
  readonly showAddTrack: ComputedRef<boolean>;
  readonly showAddCycle: ComputedRef<boolean>;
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
  setCycleOutcome(cycle: string, outcome: string): void;
  setGoalOutcome(goal: string, outcome: string): void;
  appendCycleRemark(cycle: string, text: string, atMs: number): void;
  finishCycle(cycle: string): void;
  openGoalEdit(goal: string | null): void;
  closeGoalEdit(): void;
  closeFirstGoal(): void;
  setTrayDock(dock: "top" | "bottom"): void;
  setSearchQuery(query: string): void;
  stepSearch(delta: number): void;
  undo(): void;
  redo(): void;
  clearUndoHistory(): void;
  flashUndoHint(label: string): void;
};

export function createUiModel(): UiModel {
  const mode = ref<"boot" | "auth" | "workspace">("boot");
  const retryVisible = ref(false);
  const firstGoalOpen = ref(false);
  const noticeText = ref("");
  const noticeTone = ref<NoticeTone>("clear");
  const who = ref<string | null>(null);
  const verifiedEmail = ref<string | null>(null);
  const authClearToken = ref(0);
  const passwordOpen = ref(false);
  const settingsOpen = ref(false);
  const plans = ref<readonly PlanRecord[]>([]);
  const openPlanId = ref<string | null>(null);
  const plansVersion = ref<number | null>(null);
  const plan = ref<PlanRecord | null>(null);
  const planPhase = ref<PlanPhase | null>(null);
  const backlogVersion = ref<number | null>(null);
  const focusOpen = ref(false);
  const reviewCycle = ref<string | null>(null);
  const reviewNotes = ref<ReviewPlanNotes>(emptyReviewPlanNotes());
  const selectedGoal = ref<string | null>(null);
  const goalEdit = ref<GoalEditTarget | null>(null);
  const trayDock = ref<"top" | "bottom">("bottom");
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
  let reviewingHistory = false;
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
    return {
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

  const emptyTrackTarget = computed((): string | null => {
    const bare = tracks.value.find((row) => row.cycles.length === 0);
    if (bare === undefined) return null;
    return bare.track;
  });

  const showBoardEmpty = computed((): boolean => {
    if (!planReady.value || focusOpen.value) return false;
    return boardHasNoCycles(tracks.value);
  });

  const showAddTrack = computed(
    () => showBoardEmpty.value && tracks.value.length === 0,
  );

  const showAddCycle = computed(
    () => showBoardEmpty.value && emptyTrackTarget.value !== null,
  );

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
    if (tracks.value.length === 0) return "Add a track to open the calendar.";
    return "Add a cycle on this track so goals can be scheduled.";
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

  function persistReviewNotes(): void {
    const openId = plan.value?.plan;
    if (openId === undefined) return;
    saveReviewPlanNotes(openId, reviewNotes.value, browserReviewStorage());
  }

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
      firstGoalOpen.value = false;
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
    firstGoalOpen.value = false;
    focusOpen.value = loadFocusOpen(next.plan, browserFocusStorage());
    reviewNotes.value = loadReviewPlanNotes(next.plan, browserReviewStorage());
  }

  function setFocusOpen(open: boolean): void {
    focusOpen.value = open;
    const openId = plan.value?.plan;
    if (openId !== undefined) {
      saveFocusOpen(openId, open, browserFocusStorage());
    }
    if (open) {
      goalEdit.value = null;
      firstGoalOpen.value = false;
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

  function setCycleOutcome(cycle: string, outcome: string): void {
    const before = cycleNotesOf(reviewNotes.value, cycle).outcome;
    if (before === outcome) return;
    reviewNotes.value = withCycleOutcome(reviewNotes.value, cycle, outcome);
    persistReviewNotes();
    if (reviewingHistory) return;
    undoStack.pushCoalesced({
      key: `cycleOutcome:${cycle}`,
      windowMs: 500,
      entry: {
        label: "Cycle outcome",
        undo: () => {
          reviewingHistory = true;
          try {
            setCycleOutcome(cycle, before);
          } finally {
            reviewingHistory = false;
          }
        },
        redo: () => {
          reviewingHistory = true;
          try {
            setCycleOutcome(cycle, outcome);
          } finally {
            reviewingHistory = false;
          }
        },
      },
    });
  }

  function setGoalOutcome(goal: string, outcome: string): void {
    const before = goalOutcomeOf(reviewNotes.value, goal);
    if (before === outcome) return;
    reviewNotes.value = withGoalOutcome(reviewNotes.value, goal, outcome);
    persistReviewNotes();
    if (reviewingHistory) return;
    undoStack.pushCoalesced({
      key: `goalOutcome:${goal}`,
      windowMs: 500,
      entry: {
        label: "Goal outcome",
        undo: () => {
          reviewingHistory = true;
          try {
            setGoalOutcome(goal, before);
          } finally {
            reviewingHistory = false;
          }
        },
        redo: () => {
          reviewingHistory = true;
          try {
            setGoalOutcome(goal, outcome);
          } finally {
            reviewingHistory = false;
          }
        },
      },
    });
  }

  function appendCycleRemark(cycle: string, text: string, atMs: number): void {
    const trimmed = text.trim();
    if (trimmed.length === 0) return;
    reviewNotes.value = withAppendedRemark(reviewNotes.value, cycle, {
      atMs,
      text: trimmed,
    });
    persistReviewNotes();
    if (reviewingHistory) return;
    undoStack.push({
      label: "Cycle remark",
      undo: () => {
        reviewingHistory = true;
        try {
          reviewNotes.value = withRemarksPopped(reviewNotes.value, cycle);
          persistReviewNotes();
        } finally {
          reviewingHistory = false;
        }
      },
      redo: () => {
        reviewingHistory = true;
        try {
          appendCycleRemark(cycle, trimmed, atMs);
        } finally {
          reviewingHistory = false;
        }
      },
    });
  }

  function finishCycle(cycle: string): void {
    const prior = cycleNotesOf(reviewNotes.value, cycle);
    if (prior.finished) return;
    reviewNotes.value = withFinishedCycle(reviewNotes.value, cycle);
    persistReviewNotes();
    if (reviewingHistory) return;
    undoStack.push({
      label: "Finish cycle",
      undo: () => {
        reviewingHistory = true;
        try {
          reviewNotes.value = withUnfinishedCycle(reviewNotes.value, cycle);
          persistReviewNotes();
        } finally {
          reviewingHistory = false;
        }
      },
      redo: () => {
        reviewingHistory = true;
        try {
          finishCycle(cycle);
        } finally {
          reviewingHistory = false;
        }
      },
    });
  }

  function openGoalEdit(goal: string | null): void {
    if (goal === null) {
      if (goals.value.size === 0) {
        firstGoalOpen.value = true;
        goalEdit.value = null;
        selectedGoal.value = null;
        return;
      }
      goalEdit.value = { kind: "create" };
      selectedGoal.value = null;
      return;
    }
    firstGoalOpen.value = false;
    goalEdit.value = { kind: "edit", goal };
    selectedGoal.value = goal;
  }

  function closeGoalEdit(): void {
    goalEdit.value = null;
  }

  function closeFirstGoal(): void {
    firstGoalOpen.value = false;
  }

  function setTrayDock(dock: "top" | "bottom"): void {
    trayDock.value = dock;
  }

  function setSearchQuery(query: string): void {
    searchQuery.value = query;
    searchFocusIndex.value = 0;
  }

  function stepSearch(delta: number): void {
    const matches = searchMatches.value;
    if (matches.length === 0) {
      searchFocusIndex.value = 0;
      return;
    }
    searchFocusIndex.value =
      (((searchFocusIndex.value + delta) % matches.length) + matches.length) %
      matches.length;
  }

  function undo(): void {
    undoStack.undo();
  }

  function redo(): void {
    undoStack.redo();
  }

  function clearUndoHistory(): void {
    undoStack.clear();
  }

  function flashUndoHint(label: string): void {
    noticeText.value = `${label} · Undo`;
    noticeTone.value = "info";
    if (hintTimer !== null) clearTimeout(hintTimer);
    hintTimer = setTimeout(() => {
      hintTimer = null;
      if (noticeText.value === `${label} · Undo`) {
        noticeText.value = "";
        noticeTone.value = "clear";
      }
    }, 2800);
  }

  return {
    mode,
    retryVisible,
    firstGoalOpen,
    noticeText,
    noticeTone,
    who,
    verifiedEmail,
    authClearToken,
    passwordOpen,
    settingsOpen,
    plans,
    openPlanId,
    plansVersion,
    plan,
    planPhase,
    backlogVersion,
    focusOpen,
    reviewCycle,
    reviewNotes,
    selectedGoal,
    goalEdit,
    trayDock,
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
    emptyTrackTarget,
    showBoardEmpty,
    showAddTrack,
    showAddCycle,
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
    setCycleOutcome,
    setGoalOutcome,
    appendCycleRemark,
    finishCycle,
    openGoalEdit,
    closeGoalEdit,
    closeFirstGoal,
    setTrayDock,
    setSearchQuery,
    stepSearch,
    undo,
    redo,
    clearUndoHistory,
    flashUndoHint,
  };
}
