import { type ComputedRef, computed, type Ref, ref } from "vue";
import type { DependencyEdge } from "../domain/dependencies.ts";
import type { GoalRecord } from "../domain/goals.ts";
import type { ParentLink } from "../domain/parents.ts";
import type { PlanRecord } from "../domain/plans.ts";
import type { DueRow, SchedulePlacement } from "../domain/schedule.ts";
import type { WireTrackRow } from "../domain/tracks.ts";
import { saveFocusOpen } from "../persist/focus.ts";
import type { BoardPaintInput } from "../scene/board.ts";
import type { NoticeTone, PlanPhase } from "./contract.ts";

const focusStoragePrefix = "whorlytail.focusOpen.";

export type UiModel = {
  readonly mode: Ref<"auth" | "workspace">;
  readonly noticeText: Ref<string>;
  readonly noticeTone: Ref<NoticeTone>;
  readonly who: Ref<string | null>;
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
  readonly selectedGoal: Ref<string | null>;
  readonly goals: Ref<ReadonlyMap<string, GoalRecord>>;
  readonly blocks: Ref<readonly DependencyEdge[]>;
  readonly parents: Ref<readonly ParentLink[]>;
  readonly tracks: Ref<readonly WireTrackRow[]>;
  readonly schedule: Ref<readonly SchedulePlacement[]>;
  readonly dues: Ref<readonly DueRow[]>;
  readonly timeZone: Ref<string>;
  readonly boardPaint: ComputedRef<BoardPaintInput | null>;
  readonly planReady: ComputedRef<boolean>;
  readonly emptyTrackTarget: ComputedRef<string | null>;
  readonly showBoardEmpty: ComputedRef<boolean>;
  readonly showAddTrack: ComputedRef<boolean>;
  readonly showAddCycle: ComputedRef<boolean>;
  readonly boardEmptyCopy: ComputedRef<string>;
  readonly reviewHeading: ComputedRef<string>;
  readonly goalCount: ComputedRef<number>;
  setOpenPlan(plan: PlanRecord | null, phase: PlanPhase | null): void;
  setFocusOpen(open: boolean): void;
  toggleFocus(): void;
  openReview(cycle: string): void;
  closeReview(): void;
};

export function createUiModel(): UiModel {
  const mode = ref<"auth" | "workspace">("auth");
  const noticeText = ref("");
  const noticeTone = ref<NoticeTone>("clear");
  const who = ref<string | null>(null);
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
  const selectedGoal = ref<string | null>(null);
  const goals = ref<ReadonlyMap<string, GoalRecord>>(new Map());
  const blocks = ref<readonly DependencyEdge[]>([]);
  const parents = ref<readonly ParentLink[]>([]);
  const tracks = ref<readonly WireTrackRow[]>([]);
  const schedule = ref<readonly SchedulePlacement[]>([]);
  const dues = ref<readonly DueRow[]>([]);
  const timeZone = ref("UTC");

  const planReady = computed(
    () => plan.value !== null && planPhase.value === "ready",
  );

  const goalCount = computed(() => goals.value.size);

  const boardPaint = computed((): BoardPaintInput | null => {
    if (!planReady.value) return null;
    return {
      goals: goals.value,
      blocks: blocks.value,
      parents: parents.value,
      tracks: tracks.value,
      schedule: schedule.value,
      dues: dues.value,
      timeZone: timeZone.value,
      nowMs: Date.now(),
    };
  });

  const emptyTrackTarget = computed((): string | null => {
    const bare = tracks.value.find((row) => row.cycles.length === 0);
    if (bare === undefined) return null;
    return bare.track;
  });

  const showBoardEmpty = computed((): boolean => {
    if (!planReady.value || focusOpen.value) return false;
    if (tracks.value.length === 0) return true;
    return emptyTrackTarget.value !== null;
  });

  const showAddTrack = computed(
    () => showBoardEmpty.value && tracks.value.length === 0,
  );

  const showAddCycle = computed(
    () => showBoardEmpty.value && emptyTrackTarget.value !== null,
  );

  const boardEmptyCopy = computed((): string => {
    if (tracks.value.length === 0) return "Add a track to open the calendar.";
    return "Add a cycle on this track so goals can be scheduled.";
  });

  const reviewHeading = computed((): string => {
    const cycle = reviewCycle.value;
    if (cycle === null) return "Review";
    return `Review · ${shortCycle(cycle)}`;
  });

  function setOpenPlan(next: PlanRecord | null, phase: PlanPhase | null): void {
    plan.value = next;
    planPhase.value = phase;
    if (next === null) {
      focusOpen.value = false;
      reviewCycle.value = null;
      selectedGoal.value = null;
      goals.value = new Map();
      blocks.value = [];
      parents.value = [];
      tracks.value = [];
      schedule.value = [];
      dues.value = [];
      return;
    }
    focusOpen.value = readStoredFocusOpen(next.plan);
  }

  function setFocusOpen(open: boolean): void {
    focusOpen.value = open;
    const openId = plan.value?.plan;
    if (openId !== undefined) saveFocusOpen(openId, open);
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

  return {
    mode,
    noticeText,
    noticeTone,
    who,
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
    selectedGoal,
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
    boardEmptyCopy,
    reviewHeading,
    goalCount,
    setOpenPlan,
    setFocusOpen,
    toggleFocus,
    openReview,
    closeReview,
  };
}

/**
 * Unset → Focus closed (empty-plan ground first).
 * Explicit 0/1 round-trips last-used Focus once the player has chosen.
 */
function readStoredFocusOpen(plan: string): boolean {
  try {
    const raw = globalThis.localStorage.getItem(focusStoragePrefix + plan);
    if (raw === "0") return false;
    if (raw === "1") return true;
  } catch {
    /* private mode */
  }
  return false;
}

function shortCycle(cycle: string): string {
  const slash = cycle.lastIndexOf("/");
  return slash >= 0 ? cycle.slice(slash + 1).slice(0, 12) : cycle.slice(0, 12);
}
