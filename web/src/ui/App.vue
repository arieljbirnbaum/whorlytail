<script setup lang="ts">
import {
  computed,
  inject,
  onBeforeUnmount,
  onMounted,
  ref,
  useTemplateRef,
  watch,
} from "vue";
import { persistAndApplyTheme } from "../design/mount.ts";
import type { ThemeId } from "../design/tokens.ts";
import {
  pointerInsideId,
  rememberFocus,
  restoreFocus,
  topModalHoldsPointer,
  topModalOpen,
} from "../design/ui/overlay-a11y.ts";
import WtBanner from "../design/ui/WtBanner.vue";
import WtDrawerHandle from "../design/ui/WtDrawerHandle.vue";
import WtIcon from "../design/ui/WtIcon.vue";
import WtToast from "../design/ui/WtToast.vue";
import WtTopBar from "../design/ui/WtTopBar.vue";
import {
  cycleIntervalMs,
  findCyclePlacement,
  findTrackRow,
  trackOverlapsInterval,
} from "../domain/cycle-geometry.ts";
import { resolveInstantMs } from "../domain/datetime.ts";
import { findCurrentCycles } from "../domain/do.ts";
import { nextCycleForPunt, reviewableCycles } from "../domain/focus.ts";
import type { GoalState } from "../domain/goals.ts";
import { isFinished } from "../domain/goals.ts";
import type { CycleRemark } from "../domain/review.ts";
import type { CycleInterval } from "../domain/tracks.ts";
import { findCycleTrack } from "../domain/tracks.ts";
import {
  browserPlanVisibilityStorage,
  loadPlanVisibility,
  type PlanVisibility,
  savePlanVisibility,
} from "../persist/plan-visibility.ts";
import { browserThemeStorage, loadTheme } from "../persist/theme.ts";
import type { BoardHudState } from "../scene/board.ts";
import AuthPanel from "../shell/AuthPanel.vue";
import BacklogTray, { type TrayAddMode } from "../shell/BacklogTray.vue";
import CalendarHud from "../shell/CalendarHud.vue";
import ChronographRail from "../shell/ChronographRail.vue";
import CycleCard from "../shell/CycleCard.vue";
import CycleEndpointPopover from "../shell/CycleEndpointPopover.vue";
import CycleLogRail from "../shell/CycleLogRail.vue";
import FirstGoalPrompt from "../shell/FirstGoalPrompt.vue";
import FocusPanel from "../shell/FocusPanel.vue";
import GoalEditCard from "../shell/GoalEditCard.vue";
import MarkMenu from "../shell/MarkMenu.vue";
import type { BoardColumnRect } from "../shell/PlanBoardLeaf.vue";
import PlanBoardLeaf from "../shell/PlanBoardLeaf.vue";
import PlanSetup from "../shell/PlanSetup.vue";
import PlansDrawer from "../shell/PlansDrawer.vue";
import PlansMenu from "../shell/PlansMenu.vue";
import ReviewPanel from "../shell/ReviewPanel.vue";
import SettingsModal from "../shell/SettingsModal.vue";
import TracksPanel from "../shell/TracksPanel.vue";
import type { SignUpInput } from "./contract.ts";
import { intentBusKey, uiModelKey, viewActionsKey } from "./keys.ts";
import { cyclePlaceLabel } from "./labels.ts";

const injectedModel = inject(uiModelKey);
const injectedBus = inject(intentBusKey);
const injectedActions = inject(viewActionsKey);
if (
  injectedModel === undefined ||
  injectedBus === undefined ||
  injectedActions === undefined
) {
  throw new Error("App requires ui model, intent bus, and view actions");
}
const model = injectedModel;
const bus = injectedBus;
const actionsRef = injectedActions;

const mode = model.mode;
const retryVisible = model.retryVisible;
const firstGoalOpen = model.firstGoalOpen;
const noticeText = model.noticeText;
const noticeTone = model.noticeTone;
const noticeUndo = model.noticeUndo;
const who = model.who;
const verifiedEmail = model.verifiedEmail;
const authClearToken = model.authClearToken;
const settingsOpen = model.settingsOpen;
const plans = model.plans;
const openPlanId = model.openPlanId;
const plansVersion = model.plansVersion;
const plan = model.plan;
const planPhase = model.planPhase;
const backlogVersion = model.backlogVersion;
const focusOpen = model.focusOpen;
const reviewCycle = model.reviewCycle;
const reviewNotes = model.reviewNotes;
const finishedCycles = model.finishedCycles;
const selectedGoal = model.selectedGoal;
const goalEdit = model.goalEdit;
const searchQuery = model.searchQuery;
const experiments = model.experiments;
const goals = model.goals;
const blocks = model.blocks;
const parents = model.parents;
const tracks = model.tracks;
const schedule = model.schedule;
const dues = model.dues;
const timeZone = model.timeZone;
const boardPaint = model.boardPaint;
const boardEmptyCopy = model.boardEmptyCopy;
const showBoardEmpty = model.showBoardEmpty;
const showAddTrack = model.showAddTrack;
const showAddCycle = model.showAddCycle;
const showEmptyTrackHints = model.showEmptyTrackHints;
const emptyTracks = model.emptyTracks;
const reviewHeading = model.reviewHeading;
const emptyTrackTarget = model.emptyTrackTarget;
const searchMatches = model.searchMatches;
const searchFocusGoal = model.searchFocusGoal;
const canUndo = model.canUndo;
const canRedo = model.canRedo;

let settingsReturnFocus: HTMLElement | null = null;
let cycleChromeReturnFocus: HTMLElement | null = null;
const boardLeaf = useTemplateRef<{
  ensureGoalVisible: (goal: string) => void;
  dropGoalFromClient: (goal: string, clientX: number, clientY: number) => void;
} | null>("boardLeaf");
const plansMenuOpen = ref(false);
const markMenuOpen = ref(false);
const theme = ref<ThemeId>(loadTheme(browserThemeStorage()));
const visibilityEpoch = ref(0);
const planVisibilityStorage = browserPlanVisibilityStorage();
const inspectedCycle = ref<string | null>(null);
const endpointCycle = ref<string | null>(null);
const devMode = new URLSearchParams(window.location.search).get("dev") === "1";
const searchOpen = ref(false);
const trayOpen = ref(false);
const plansDrawerOpen = ref(false);
const mobilePlan = ref(window.matchMedia("(max-width: 767px)").matches);
const chronoPeek = ref(0);
const chronoPulled = ref(false);
const logOpen = ref(true);
const logDrawer = ref(false);
const focusEmpty = ref(false);
const focusUnfinished = ref(false);
const reviewFrom = ref<"calendar" | "focus">("focus");
const backlogTray = useTemplateRef<{
  focusSearch: () => void;
  scrollGoalIntoView: (goal: string) => void;
} | null>("backlogTray");
const boardHud = ref<BoardHudState>({
  nowOffscreen: false,
  nowDirection: "up",
  nowMs: Date.now(),
});
const nowMs = ref(Date.now());
const CLOCK_TICK_MS = 30_000;
let clockTimer: ReturnType<typeof setInterval> | undefined;
const topBar = useTemplateRef<{
  markTrigger: HTMLButtonElement | null;
  plansTrigger: HTMLButtonElement | null;
}>("topBar");
const markTrigger = computed(() => topBar.value?.markTrigger ?? null);
const plansTrigger = computed(() => topBar.value?.plansTrigger ?? null);
let stopInspect: (() => void) | null = null;
let stopReviewOpen: (() => void) | null = null;
let stopEndpoints: (() => void) | null = null;
let stopSchedule: (() => void) | null = null;
let stopUnschedule: (() => void) | null = null;
let stopCreateCycle: (() => void) | null = null;
let stopPlaceCycle: (() => void) | null = null;
const authQuery = new URLSearchParams(window.location.search);
const resetToken = ref(authQuery.get("reset"));
const tracksOpen = ref(false);

const actions = computed(() => actionsRef.value);
const planId = computed(() => plan.value?.plan ?? null);
const planName = computed(() => plan.value?.name ?? "");
const planVisible = computed(() => plan.value !== null);
const surface = computed((): "calendar" | "focus" | "review" => {
  if (reviewCycle.value !== null) return "review";
  if (focusOpen.value) return "focus";
  return "calendar";
});
const showFocusChrome = computed(
  () => focusOpen.value && reviewCycle.value === null,
);
const logVisible = computed(() => {
  if (!showFocusChrome.value) return false;
  if (mobilePlan.value) return logDrawer.value;
  return logOpen.value;
});
const logCycle = computed((): string | null => {
  const instant = nowMs.value;
  const current = findCurrentCycles(tracks.value, instant);
  const firstCurrent = current[0];
  if (firstCurrent !== undefined) return firstCurrent.cycle;
  const reviewable = reviewableCycles({
    tracks: tracks.value,
    schedule: schedule.value,
    goals: goals.value,
    nowMs: instant,
    finishedCycles: finishedCycles.value,
  });
  const firstReviewable = reviewable[0];
  return firstReviewable === undefined ? null : firstReviewable.cycle;
});
const logCycleLabel = computed((): string => {
  const cycle = logCycle.value;
  const zone = timeZone.value;
  if (cycle === null || zone === null) return "";
  return cyclePlaceLabel({
    tracks: tracks.value,
    cycle,
    timeZone: zone,
  });
});
const beaconCalendar = computed(
  () => showFocusChrome.value && focusEmpty.value,
);
const openPlanVisibility = computed((): PlanVisibility => {
  void visibilityEpoch.value;
  const open = openPlanId.value;
  if (open === null) return "show";
  return loadPlanVisibility(open, planVisibilityStorage);
});
const tracksAvailable = computed(
  () => planVisible.value && !focusOpen.value && reviewCycle.value === null,
);
const cycleChromeOpen = computed(
  () => inspectedCycle.value !== null || endpointCycle.value !== null,
);
const boardOverlayOpen = computed(
  () =>
    goalEdit.value !== null ||
    firstGoalOpen.value ||
    reviewCycle.value !== null ||
    inspectedCycle.value !== null ||
    endpointCycle.value !== null ||
    tracksOpen.value ||
    settingsOpen.value,
);
const showTrayChrome = computed(
  () =>
    model.planReady.value && !focusOpen.value && reviewCycle.value === null,
);
const plansVersionAttr = computed(() =>
  plansVersion.value === null ? undefined : String(plansVersion.value),
);
const backlogVersionAttr = computed(() =>
  backlogVersion.value === null ? undefined : String(backlogVersion.value),
);
const zone = computed(() => timeZone.value);
const trackColumns = ref<readonly BoardColumnRect[]>([]);
const trayVisible = computed(
  () => showTrayChrome.value && (!mobilePlan.value || trayOpen.value),
);
const unfinishedPip = computed(() => {
  const instant = nowMs.value;
  const scheduled = new Set(schedule.value.map((row) => row.goal));
  for (const row of dues.value) {
    if (scheduled.has(row.goal)) continue;
    const record = goals.value.get(row.goal);
    if (record === undefined || isFinished(record.state)) continue;
    const dueMs = resolveInstantMs(row.due);
    if (dueMs !== null && dueMs < instant) return true;
  }
  return false;
});
const cycleCard = computed(() => {
  const cycle = inspectedCycle.value;
  const plan = planId.value;
  const timeZone = zone.value;
  if (cycle === null || plan === null || timeZone === null) {
    return null;
  }
  if (focusOpen.value && reviewCycle.value === null) {
    return null;
  }
  return { cycle, plan, timeZone };
});
const showTracksPanel = computed(
  () =>
    tracksOpen.value &&
    model.planReady.value &&
    !focusOpen.value &&
    planId.value !== null &&
    zone.value !== null,
);

watch(planVisible, (visible) => {
  if (!visible) {
    plansMenuOpen.value = false;
    markMenuOpen.value = false;
    tracksOpen.value = false;
  }
});

watch(mode, (next) => {
  if (next !== "workspace") {
    plansMenuOpen.value = false;
    markMenuOpen.value = false;
    tracksOpen.value = false;
    settingsOpen.value = false;
  }
});

watch(focusOpen, (open) => {
  if (open) {
    searchOpen.value = false;
    tracksOpen.value = false;
    inspectedCycle.value = null;
    endpointCycle.value = null;
    markMenuOpen.value = false;
    trayOpen.value = false;
    plansDrawerOpen.value = false;
    chronoPeek.value = 0;
    chronoPulled.value = false;
    logOpen.value = true;
    logDrawer.value = false;
    return;
  }
  chronoPeek.value = 0;
  chronoPulled.value = false;
  logDrawer.value = false;
});

watch(reviewCycle, (cycle) => {
  if (cycle === null) return;
  searchOpen.value = false;
  tracksOpen.value = false;
  inspectedCycle.value = null;
  endpointCycle.value = null;
  markMenuOpen.value = false;
  trayOpen.value = false;
  chronoPulled.value = false;
  logDrawer.value = false;
});

watch(settingsOpen, (open) => {
  if (open) {
    const previous = rememberFocus();
    settingsReturnFocus =
      previous !== null && previous.closest("#mark-menu") !== null
        ? markTrigger.value
        : previous;
    return;
  }
  restoreFocus(settingsReturnFocus);
  settingsReturnFocus = null;
});

watch(cycleChromeOpen, (open, wasOpen) => {
  if (open && !wasOpen) {
    cycleChromeReturnFocus = rememberFocus();
    return;
  }
  if (!open && wasOpen) {
    restoreFocus(cycleChromeReturnFocus);
    cycleChromeReturnFocus = null;
  }
});

watch(tracks, (rows) => {
  const cycle = inspectedCycle.value;
  if (cycle !== null) {
    const alive = rows.some((track) =>
      track.cycles.some((row) => row.cycle === cycle),
    );
    if (!alive) inspectedCycle.value = null;
  }
  const endpoints = endpointCycle.value;
  if (endpoints === null) return;
  const endpointAlive = rows.some((track) =>
    track.cycles.some((row) => row.cycle === endpoints),
  );
  if (!endpointAlive) endpointCycle.value = null;
});

watch(searchFocusGoal, (goal) => {
  if (goal === null) return;
  if (mobilePlan.value) trayOpen.value = true;
  backlogTray.value?.scrollGoalIntoView(goal);
});

function onLogIn(username: string, password: string): void {
  actions.value?.logIn(username, password);
}

function onSignUp(input: SignUpInput): void {
  actions.value?.signUp(input);
}

function onRequestPasswordReset(username: string): void {
  actions.value?.requestPasswordReset(username);
}

function onCompletePasswordReset(token: string, newPassword: string): void {
  actions.value?.completePasswordReset(token, newPassword);
  resetToken.value = null;
}

function onLogOut(): void {
  actions.value?.logOut();
}

function onPasswordSubmit(currentPassword: string, newPassword: string): void {
  actions.value?.changePassword(currentPassword, newPassword);
}

function onEmailSubmit(email: string): void {
  actions.value?.requestEmailChange(email);
}

function onOpenPlan(next: string): void {
  plansDrawerOpen.value = false;
  actions.value?.openPlan(next);
}

function onCreatePlan(name: string): void {
  actions.value?.createPlan(name);
}

function onSetSurface(next: "calendar" | "focus"): void {
  if (reviewCycle.value !== null) bus.publish({ kind: "closeReview" });
  const wantFocus = next === "focus";
  if (focusOpen.value === wantFocus) return;
  bus.publish({ kind: "setFocus", open: wantFocus });
}

function visibilityOf(plan: string): PlanVisibility {
  void visibilityEpoch.value;
  return loadPlanVisibility(plan, planVisibilityStorage);
}

function onSetVisibility(plan: string, visibility: PlanVisibility): void {
  savePlanVisibility(plan, visibility, planVisibilityStorage);
  visibilityEpoch.value += 1;
}

function chooseTheme(next: ThemeId): void {
  const previous = theme.value;
  if (previous === next) return;
  persistAndApplyTheme(document, next);
  theme.value = next;
  model.undoStack.push({
    label: "Theme",
    undo: () => {
      persistAndApplyTheme(document, previous);
      theme.value = previous;
    },
    redo: () => {
      persistAndApplyTheme(document, next);
      theme.value = next;
    },
  });
}

function onToggleMark(): void {
  const next = !markMenuOpen.value;
  markMenuOpen.value = next;
  if (next) dismissChrome("mark");
}

function onOpenSettings(): void {
  markMenuOpen.value = false;
  settingsOpen.value = true;
  dismissChrome("settings");
}

function onUndo(): void {
  model.undo();
}

function onRedo(): void {
  model.redo();
}

function dismissChrome(
  keep: "plans" | "tracks" | "settings" | "mark" | "cycle" | "endpoints",
): void {
  if (keep !== "plans") plansMenuOpen.value = false;
  if (keep !== "tracks") tracksOpen.value = false;
  if (keep !== "settings") settingsOpen.value = false;
  if (keep !== "mark") markMenuOpen.value = false;
  if (keep !== "cycle") inspectedCycle.value = null;
  if (keep !== "endpoints") endpointCycle.value = null;
}

function onPlansMenu(open: boolean): void {
  plansMenuOpen.value = open;
  if (open) dismissChrome("plans");
}

function onOpenTracks(): void {
  plansMenuOpen.value = false;
  onToggleTracks();
}

function onHistoryKey(event: KeyboardEvent): void {
  if (event.key === "Escape" && mode.value === "workspace") {
    if (topModalOpen()) return;
    if (settingsOpen.value) return;
    const chromeOpen =
      plansMenuOpen.value ||
      markMenuOpen.value ||
      tracksOpen.value ||
      inspectedCycle.value !== null ||
      endpointCycle.value !== null;
    if (chromeOpen) {
      plansMenuOpen.value = false;
      markMenuOpen.value = false;
      tracksOpen.value = false;
      inspectedCycle.value = null;
      endpointCycle.value = null;
      return;
    }
    if (reviewCycle.value !== null) {
      onCloseReview();
      return;
    }
    if (firstGoalOpen.value) {
      pendingTrayAdd.value = null;
      model.closeFirstGoal();
      return;
    }
    if (
      trayOpen.value ||
      plansDrawerOpen.value ||
      chronoPulled.value ||
      logDrawer.value
    ) {
      trayOpen.value = false;
      plansDrawerOpen.value = false;
      chronoPulled.value = false;
      logDrawer.value = false;
      return;
    }
  }
  if (mode.value !== "workspace") return;
  const meta = event.metaKey || event.ctrlKey;
  if (!meta || event.altKey) return;
  const key = event.key.toLowerCase();
  if (key === "z" && !event.shiftKey) {
    if (!canUndo.value) return;
    event.preventDefault();
    model.undo();
    return;
  }
  if ((key === "z" && event.shiftKey) || key === "y") {
    if (!canRedo.value) return;
    event.preventDefault();
    model.redo();
  }
}

function onBarPointer(event: PointerEvent): void {
  const target = event.target;
  if (!(target instanceof Node)) return;
  if (topModalHoldsPointer(target)) return;
  if (tracksOpen.value) {
    const panel = document.getElementById("tracks-panel");
    if (panel !== null && !panel.contains(target)) {
      const trigger = document.getElementById("show-tracks");
      if (trigger === null || !trigger.contains(target)) tracksOpen.value = false;
    }
  }
  if (inspectedCycle.value !== null || endpointCycle.value !== null) {
    const inCard = pointerInsideId("cycle-card", target);
    const inPopover = pointerInsideId("cycle-endpoint-popover", target);
    if (!inCard && !inPopover) onCycleChromeOutside();
  }
}

onMounted(() => {
  syncMobilePlan();
  nowMs.value = Date.now();
  clockTimer = setInterval(() => {
    nowMs.value = Date.now();
  }, CLOCK_TICK_MS);
  window.addEventListener("resize", syncMobilePlan);
  window.addEventListener("keydown", onHistoryKey);
  window.addEventListener("pointerdown", onBarPointer);
  stopReviewOpen = bus.subscribe({
    kind: "openCycleReview",
    listener: () => {
      reviewFrom.value = focusOpen.value ? "focus" : "calendar";
    },
  });
  stopInspect = bus.subscribe({
    kind: "inspectCycle",
    listener: (intent) => {
      dismissChrome("cycle");
      inspectedCycle.value = intent.cycle;
    },
  });
  stopEndpoints = bus.subscribe({
    kind: "openCycleEndpoints",
    listener: (intent) => {
      dismissChrome("endpoints");
      endpointCycle.value = intent.cycle;
    },
  });
  stopSchedule = bus.subscribe({
    kind: "scheduleGoal",
    listener: (intent) => {
      const open = planId.value;
      if (open === null) return;
      actions.value?.setSchedule(open, intent.goal, intent.cycle);
    },
  });
  stopUnschedule = bus.subscribe({
    kind: "unscheduleGoal",
    listener: (intent) => {
      const open = planId.value;
      if (open === null) return;
      actions.value?.unsetSchedule(open, intent.goal);
    },
  });
  stopCreateCycle = bus.subscribe({
    kind: "createCycle",
    listener: (intent) => {
      applyCreateCycle(intent.track, intent.interval);
    },
  });
  stopPlaceCycle = bus.subscribe({
    kind: "placeCycle",
    listener: (intent) => {
      applyPlaceCycle(intent.cycle, intent.track, intent.interval);
    },
  });
});

onBeforeUnmount(() => {
  if (clockTimer !== undefined) {
    clearInterval(clockTimer);
    clockTimer = undefined;
  }
  window.removeEventListener("resize", syncMobilePlan);
  window.removeEventListener("keydown", onHistoryKey);
  window.removeEventListener("pointerdown", onBarPointer);
  stopInspect?.();
  stopInspect = null;
  stopReviewOpen?.();
  stopReviewOpen = null;
  stopEndpoints?.();
  stopEndpoints = null;
  stopSchedule?.();
  stopSchedule = null;
  stopUnschedule?.();
  stopUnschedule = null;
  stopCreateCycle?.();
  stopCreateCycle = null;
  stopPlaceCycle?.();
  stopPlaceCycle = null;
});

function onToggleTracks(): void {
  if (focusOpen.value) return;
  const next = !tracksOpen.value;
  tracksOpen.value = next;
  if (next) dismissChrome("tracks");
}

function onCloseTracks(): void {
  tracksOpen.value = false;
}

function onCloseCycle(): void {
  inspectedCycle.value = null;
}

function onCloseEndpoints(): void {
  endpointCycle.value = null;
}

function onCycleChromeOutside(): void {
  inspectedCycle.value = null;
  endpointCycle.value = null;
}

function applyCreateCycle(track: string, interval: CycleInterval): void {
  const open = planId.value;
  if (open === null) return;
  const row = findTrackRow(tracks.value, track);
  const span = cycleIntervalMs(interval);
  if (row === null || span === null) return;
  if (
    trackOverlapsInterval({
      track: row,
      interval: span,
      ignoreCycle: null,
    })
  )
    return;
  actions.value?.addCycleInterval(open, track, interval);
}

function applyPlaceCycle(
  cycle: string,
  track: string,
  interval: CycleInterval,
): void {
  const open = planId.value;
  if (open === null) return;
  const row = findTrackRow(tracks.value, track);
  const span = cycleIntervalMs(interval);
  if (row === null || span === null) return;
  if (
    trackOverlapsInterval({
      track: row,
      interval: span,
      ignoreCycle: cycle,
    })
  )
    return;
  const current = findCycleTrack(tracks.value, cycle);
  const existing = findCyclePlacement(tracks.value, cycle);
  const intervalChanged =
    existing === null ||
    existing.interval.startMs !== span.startMs ||
    existing.interval.endMs !== span.endMs;
  if (current !== null && current !== track) {
    const origin = findTrackRow(tracks.value, current);
    const originFitsNew =
      origin !== null &&
      !trackOverlapsInterval({
        track: origin,
        interval: span,
        ignoreCycle: cycle,
      });
    const destFitsOld =
      existing !== null &&
      !trackOverlapsInterval({
        track: row,
        interval: existing.interval,
        ignoreCycle: cycle,
      });
    if (intervalChanged && !originFitsNew) {
      if (!destFitsOld) return;
      actions.value?.moveCycle(open, cycle, track);
      actions.value?.setCycleInterval(open, cycle, interval);
      return;
    }
    if (intervalChanged) {
      actions.value?.setCycleInterval(open, cycle, interval);
    }
    actions.value?.moveCycle(open, cycle, track);
    return;
  }
  if (intervalChanged) {
    actions.value?.setCycleInterval(open, cycle, interval);
  }
}

function onCycleGoal(goal: string): void {
  bus.publish({ kind: "selectGoal", goal });
  bus.publish({ kind: "openGoalEdit", goal });
}

const pendingTrayAdd = ref<{
  readonly mode: TrayAddMode;
  readonly anchor: string | null;
} | null>(null);

function onAddGoalFab(mode: TrayAddMode): void {
  pendingTrayAdd.value = {
    mode,
    anchor: selectedGoal.value,
  };
  bus.publish({ kind: "openGoalEdit", goal: null });
}

function applyPendingTrayAdd(created: string): void {
  const pending = pendingTrayAdd.value;
  pendingTrayAdd.value = null;
  if (pending === null) return;
  const open = planId.value;
  const current = actions.value;
  const anchor = pending.anchor;
  if (open === null || current === null || anchor === null) return;
  if (pending.mode === "subgoal") {
    current.setParent(open, created, anchor);
    return;
  }
  if (pending.mode !== "sequence") return;
  const parent = parents.value.find((link) => link.child === anchor);
  if (parent === undefined) return;
  current.setParent(open, created, parent.parent);
}

function onCloseFirstGoal(): void {
  pendingTrayAdd.value = null;
  model.closeFirstGoal();
}

function onCreateFirstGoal(title: string): void {
  const open = planId.value;
  const current = actions.value;
  if (open === null || current === null) return;
  const goal = current.addGoal(open, title, "");
  if (goal.length > 0) {
    model.selectedGoal.value = goal;
    applyPendingTrayAdd(goal);
  }
  model.closeFirstGoal();
}

function onRetryLoad(): void {
  actions.value?.retryLoad();
}

function onOpenSearch(): void {
  searchOpen.value = true;
}

function onCloseSearch(): void {
  searchOpen.value = false;
  model.setSearchQuery("");
}

function onSearchQuery(value: string): void {
  model.setSearchQuery(value);
}

function onCloseGoalEdit(): void {
  pendingTrayAdd.value = null;
  bus.publish({ kind: "closeGoalEdit" });
}

function onGoalCreated(goal: string): void {
  model.selectedGoal.value = goal;
  model.goalEdit.value = { kind: "edit", goal };
  applyPendingTrayAdd(goal);
}

function onAddTrack(): void {
  const open = planId.value;
  if (open === null) return;
  actions.value?.addTrack(open);
}

function onAddCycle(): void {
  const track = emptyTrackTarget.value;
  if (track === null) return;
  onAddCycleOnTrack(track);
}

function onAddCycleOnTrack(track: string): void {
  const open = planId.value;
  const zoneValue = zone.value;
  if (open === null || zoneValue === null) return;
  actions.value?.addCycle(open, track, zoneValue);
}

function onBoardColumns(columns: readonly BoardColumnRect[]): void {
  trackColumns.value = columns;
}

function onBoardHud(hud: BoardHudState): void {
  boardHud.value = hud;
  nowMs.value = hud.nowMs;
}

function onDropTrayGoal(goal: string, clientX: number, clientY: number): void {
  boardLeaf.value?.dropGoalFromClient(goal, clientX, clientY);
}

function onToggleTrayDrawer(): void {
  const next = !trayOpen.value;
  trayOpen.value = next;
  if (next) plansDrawerOpen.value = false;
}

function onTogglePlansDrawer(): void {
  const next = !plansDrawerOpen.value;
  plansDrawerOpen.value = next;
  if (next) trayOpen.value = false;
}

function onTrayGoalState(goal: string, state: GoalState): void {
  const open = planId.value;
  if (open === null || actions.value === null) return;
  actions.value.setGoalState(open, goal, state);
}

function syncMobilePlan(): void {
  const nextMobile = window.matchMedia("(max-width: 767px)").matches;
  if (nextMobile === mobilePlan.value) {
    if (!nextMobile) trayOpen.value = true;
    return;
  }
  mobilePlan.value = nextMobile;
  trayOpen.value = !nextMobile;
  plansDrawerOpen.value = false;
}

function emptyTrackHintStyle(track: string): {
  readonly left: string;
  readonly width: string;
  readonly display: string;
} {
  const column = trackColumns.value.find((row) => row.track === track);
  if (column === undefined || !column.visible)
    return { left: "0px", width: "0px", display: "none" };
  return {
    left: `${String(column.x)}px`,
    width: `${String(column.width)}px`,
    display: "grid",
  };
}

function onCloseReview(): void {
  bus.publish({ kind: "closeReview" });
  if (reviewFrom.value === "calendar") {
    bus.publish({ kind: "setFocus", open: false });
    return;
  }
  bus.publish({ kind: "setFocus", open: true });
}

function onRemoveRemark(cycle: string, remark: CycleRemark): void {
  const open = planId.value;
  if (open === null || actions.value === null) return;
  actions.value.removeCycleRemark(open, cycle, remark);
}

function onReplaceRemark(
  cycle: string,
  previous: CycleRemark,
  text: string,
): void {
  const open = planId.value;
  if (open === null || actions.value === null) return;
  actions.value.replaceCycleRemark(open, cycle, previous, text);
}

function onEditCycle(cycle: string): void {
  inspectedCycle.value = cycle;
}

function onPlanNext(cycle: string): void {
  const open = planId.value;
  if (open === null || actions.value === null) return;
  actions.value.finishCycle(open, cycle);
  bus.publish({ kind: "closeReview" });
  bus.publish({ kind: "setFocus", open: false });
  bus.publish({ kind: "jumpToCycle", cycle });
}

function onToggleChronoDrawer(): void {
  const next = !chronoPulled.value;
  chronoPulled.value = next;
  if (next) logDrawer.value = false;
  if (!next) chronoPeek.value = 0;
}

function onToggleLogDrawer(): void {
  const next = !logDrawer.value;
  logDrawer.value = next;
  if (next) chronoPulled.value = false;
}

function onFocusEmpty(empty: boolean): void {
  focusEmpty.value = empty;
}

function onFocusUnfinished(hasUnfinished: boolean): void {
  focusUnfinished.value = hasUnfinished;
}

function onCycleOutcome(cycle: string, outcome: string): void {
  const open = planId.value;
  if (open === null || actions.value === null) return;
  actions.value.setCycleOutcome(open, cycle, outcome);
}

function onAppendRemark(cycle: string, text: string): void {
  const open = planId.value;
  if (open === null || actions.value === null) return;
  actions.value.appendCycleRemark(open, cycle, {
    atMs: Date.now(),
    text,
  });
}

function onFinishCycle(cycle: string): void {
  const open = planId.value;
  if (open === null || actions.value === null) return;
  actions.value.finishCycle(open, cycle);
  onCloseReview();
}

function onCloseLog(): void {
  if (mobilePlan.value) {
    logDrawer.value = false;
    return;
  }
  logOpen.value = false;
}

function onReviewState(goal: string, state: GoalState): void {
  const open = planId.value;
  if (open === null || actions.value === null) return;
  actions.value.setGoalState(open, goal, state);
}

function onReviewPunt(goal: string): void {
  const open = planId.value;
  if (open === null || actions.value === null) return;
  const record = goals.value.get(goal);
  if (record === undefined) return;
  const scheduled = schedule.value.find((row) => row.goal === goal);
  const fromCycle = scheduled === undefined ? null : scheduled.cycle;
  const cycle = nextCycleForPunt({
    tracks: tracks.value,
    nowMs: nowMs.value,
    fromCycle,
  });
  actions.value.puntGoal(open, {
    cancelGoal: goal,
    deferredTitle: record.title,
    deferredDescription: record.description,
    cycle,
    due: null,
    link: null,
  });
}

</script>

<template>
  <div
    class="shell"
    :data-mode="mode"
    :data-focus="focusOpen ? 'open' : 'closed'"
    :data-surface="surface"
    :data-log="logVisible ? 'open' : 'closed'"
    :data-chrono-peek="chronoPeek > 0 || chronoPulled ? 'true' : 'false'"
    :style="{ '--focus-chrono-tracks': String(Math.max(tracks.length, 1)) }"
  >
    <div v-if="mode === 'workspace'" class="bar-slot">
      <WtTopBar
        ref="topBar"
        :mark-open="markMenuOpen"
        :plans-open="plansMenuOpen"
        :surface="surface"
        :can-undo="canUndo"
        :can-redo="canRedo"
        :offline-queued="0"
        :beacon-calendar="beaconCalendar"
        @toggle-mark="onToggleMark"
        @toggle-plans="onPlansMenu(!plansMenuOpen)"
        @set-surface="onSetSurface"
        @undo="onUndo"
        @redo="onRedo"
      />
      <MarkMenu
        :open="markMenuOpen"
        :who="who"
        :theme="theme"
        :trigger="markTrigger"
        @close="markMenuOpen = false"
        @open-settings="onOpenSettings"
        @choose-theme="chooseTheme"
        @sign-out="onLogOut"
      />
      <PlansMenu
        :plans="plans"
        :open-plan-id="openPlanId"
        :menu-open="plansMenuOpen"
        :visibility-of="visibilityOf"
        :tracks-available="tracksAvailable"
        :trigger="plansTrigger"
        @update:menu-open="onPlansMenu"
        @open-plan="onOpenPlan"
        @create-plan="onCreatePlan"
        @set-visibility="onSetVisibility"
        @open-tracks="onOpenTracks"
      />
    </div>

    <WtBanner
      v-if="noticeTone === 'error' && noticeText.length > 0"
      id="notice"
      :message="noticeText"
      :retryable="retryVisible"
      @retry="onRetryLoad"
      @dismiss="model.clearNotice"
    />
    <p
      v-else-if="retryVisible"
      class="retry-row"
      id="retry-row"
    >
      <button type="button" id="retry-load" class="primary-act" @click="onRetryLoad">
        Retry now
      </button>
    </p>
    <WtToast
      v-if="noticeTone !== 'error' && noticeText.length > 0"
      id="notice"
      :message="noticeText"
      undo-label="Undo"
      :undoable="noticeUndo"
      @undo="onUndo"
      @dismiss="model.clearNotice"
    />

    <main class="stage">
      <div class="boot" id="session-boot" :hidden="mode !== 'boot'">
        <p class="boot-copy" :hidden="retryVisible">Loading Whorlytail…</p>
      </div>

      <div class="auth" id="auth" :hidden="mode !== 'auth'">
        <h1 class="auth-brand">
          <WtIcon name="mark" :size-px="28" />
          Whorlytail
        </h1>
        <AuthPanel
          :key="authClearToken"
          :reset-token="resetToken"
          @log-in="onLogIn"
          @sign-up="onSignUp"
          @request-password-reset="onRequestPasswordReset"
          @complete-password-reset="onCompletePasswordReset"
        />
      </div>

      <div
        class="workspace"
        id="workspace"
        :hidden="mode !== 'workspace'"
        :data-plans-version="plansVersionAttr"
      >
        <PlanSetup
          v-if="!planVisible"
          :plans="plans"
          @open-plan="onOpenPlan"
          @create-plan="onCreatePlan"
        />

        <section
          v-else
          class="scene-host"
          id="plan-detail"
          :data-plan="planId ?? undefined"
          :data-focus="focusOpen ? 'open' : 'closed'"
          :data-backlog-version="backlogVersionAttr"
          :data-plan-visibility="openPlanVisibility"
        >
          <h2 id="plan-heading" class="visually-hidden">{{ planName }}</h2>
          <p class="saving" id="plan-saving" :hidden="planPhase !== 'saving'">
            Saving this plan…
          </p>
          <p class="saving" id="plan-loading" :hidden="planPhase !== 'loading'">
            Loading goals…
          </p>
          <TracksPanel
            v-if="showTracksPanel && planId !== null && zone !== null"
            :plan="planId"
            :time-zone="zone"
            :tracks="tracks"
            :actions="actions"
            @close="onCloseTracks"
          />

          <button
            v-if="inspectedCycle !== null || endpointCycle !== null"
            type="button"
            class="cycle-chrome-backdrop"
            aria-label="Dismiss cycle details"
            @click="onCycleChromeOutside"
          />

          <CycleCard
            v-if="cycleCard !== null"
            :cycle="cycleCard.cycle"
            :time-zone="cycleCard.timeZone"
            :tracks="tracks"
            :schedule="schedule"
            :goals="goals"
            :bus="bus"
            @close="onCloseCycle"
            @open-goal="onCycleGoal"
          />

          <CycleEndpointPopover
            v-if="endpointCycle !== null && planId !== null && zone !== null"
            :cycle="endpointCycle"
            :plan="planId"
            :time-zone="zone"
            :tracks="tracks"
            :actions="actions"
            @close="onCloseEndpoints"
          />

          <div class="scene-frame" data-tray-dock="right">
            <ChronographRail
              v-if="showFocusChrome"
              :tracks="tracks"
              :schedule="schedule"
              :goals="goals"
              :now-ms="nowMs"
              :time-zone="zone"
              :plan-id="planId"
              :mobile="mobilePlan"
              :pulled="chronoPulled"
              :peek="chronoPeek"
              @update:peek="chronoPeek = $event"
            />
            <div class="wt-calendar-wrap" :hidden="surface !== 'calendar'">
              <PlanBoardLeaf
                ref="boardLeaf"
                :bus="bus"
                :focus-open="false"
                :overlay-open="boardOverlayOpen"
                :paint="boardPaint"
                :theme="theme"
                @columns="onBoardColumns"
                @hud="onBoardHud"
              >
                <div
                  class="board-empty"
                  id="board-empty"
                  :hidden="!showBoardEmpty"
                >
                  <p class="board-empty-copy" id="board-empty-copy">
                    {{ boardEmptyCopy }}
                  </p>
                  <button
                    type="button"
                    id="add-track"
                    class="primary-act"
                    :hidden="!showAddTrack"
                    @click="onAddTrack"
                  >
                    Add track
                  </button>
                  <button
                    type="button"
                    id="add-cycle"
                    :hidden="!showAddCycle"
                    @click="onAddCycle"
                  >
                    Add cycle
                  </button>
                </div>
                <div
                  class="empty-track-hints"
                  id="empty-track-hints"
                  :hidden="!showEmptyTrackHints"
                >
                  <article
                    v-for="row in emptyTracks"
                    :key="row.track"
                    class="empty-track-hint"
                    :data-track="row.track"
                    :style="emptyTrackHintStyle(row.track)"
                  >
                    <p class="empty-track-copy">No cycles here yet</p>
                    <p class="empty-track-quiet">
                      Add a weekly cycle so goals can be scheduled
                    </p>
                    <button
                      type="button"
                      class="add-cycle-local"
                      @click="onAddCycleOnTrack(row.track)"
                    >
                      + Add cycle
                    </button>
                  </article>
                </div>
              </PlanBoardLeaf>
              <CalendarHud
                v-if="showTrayChrome"
                :columns="trackColumns"
                :tracks="tracks"
                :time-zone="zone"
                :plan-id="planId"
                :now-offscreen="boardHud.nowOffscreen"
                :now-direction="boardHud.nowDirection"
                :now-ms="nowMs"
                :bus="bus"
              />
            </div>

            <BacklogTray
              v-if="showTrayChrome"
              ref="backlogTray"
              :goals="goals"
              :parents="parents"
              :blocks="blocks"
              :schedule="schedule"
              :dues="dues"
              :search-query="searchQuery"
              :search-matches="searchMatches"
              :search-open="searchOpen"
              :now-ms="nowMs"
              :mobile="mobilePlan"
              :open="trayVisible"
              :beacon-plus="goals.size === 0"
              :selected-goal="selectedGoal"
              @open-search="onOpenSearch"
              @close-search="onCloseSearch"
              @update:search-query="onSearchQuery"
              @add-goal="onAddGoalFab"
              @open-goal="onCycleGoal"
              @toggle-state="onTrayGoalState"
              @drop-goal="onDropTrayGoal"
            />

            <PlansDrawer
              v-if="mobilePlan && showTrayChrome"
              :plans="plans"
              :open-plan-id="openPlanId"
              :open="plansDrawerOpen"
              @open-plan="onOpenPlan"
            />

            <button
              v-if="mobilePlan && (trayOpen || plansDrawerOpen) && showTrayChrome"
              type="button"
              class="wt-drawer-scrim"
              aria-label="Close drawer"
              @click="trayOpen = false; plansDrawerOpen = false"
            />

            <WtDrawerHandle
              v-if="mobilePlan && showTrayChrome"
              id="plans-drawer-handle"
              side="left"
              :open="plansDrawerOpen"
              :label="plansDrawerOpen ? 'Close plans drawer' : 'Open plans drawer'"
              :unfinished="false"
              @toggle="onTogglePlansDrawer"
            />
            <WtDrawerHandle
              v-if="mobilePlan && showTrayChrome"
              id="tray-drawer-handle"
              side="right"
              :open="trayOpen"
              :label="trayOpen ? 'Close backlog drawer' : 'Open backlog drawer'"
              :unfinished="unfinishedPip"
              @toggle="onToggleTrayDrawer"
            />

            <FirstGoalPrompt
              v-if="firstGoalOpen && planId !== null"
              @close="onCloseFirstGoal"
              @create="onCreateFirstGoal"
            />

            <GoalEditCard
              v-if="goalEdit !== null && planId !== null && zone !== null"
              :target="goalEdit"
              :plan="planId"
              :time-zone="zone"
              :goals="goals"
              :blocks="blocks"
              :parents="parents"
              :tracks="tracks"
              :schedule="schedule"
              :dues="dues"
              :actions="actions"
              @close="onCloseGoalEdit"
              @created="onGoalCreated"
              @open-goal="onCycleGoal"
            />

            <FocusPanel
              v-show="showFocusChrome"
              :plan="planId"
              :open="showFocusChrome"
              :goals="goals"
              :blocks="blocks"
              :parents="parents"
              :tracks="tracks"
              :schedule="schedule"
              :dues="dues"
              :time-zone="zone"
              :experiments="experiments"
              :selected-goal="selectedGoal"
              :finished-cycles="finishedCycles"
              :notes="reviewNotes"
              :now-ms="nowMs"
              :bus="bus"
              :actions="actions"
              @update:selected-goal="selectedGoal = $event"
              @empty="onFocusEmpty"
              @unfinished="onFocusUnfinished"
            />

            <CycleLogRail
              v-if="showFocusChrome"
              :cycle="logCycle"
              :label="logCycleLabel"
              :notes="reviewNotes"
              :time-zone="zone"
              :mobile="mobilePlan"
              :open="logVisible"
              @close="onCloseLog"
              @append-remark="onAppendRemark"
              @remove-remark="onRemoveRemark"
              @replace-remark="onReplaceRemark"
            />

            <WtDrawerHandle
              v-if="mobilePlan && showFocusChrome"
              id="chrono-drawer-handle"
              side="left"
              :open="chronoPulled"
              :label="chronoPulled ? 'Close Chronograph' : 'Open Chronograph'"
              :unfinished="!chronoPulled && focusUnfinished"
              @toggle="onToggleChronoDrawer"
            />
            <WtDrawerHandle
              v-if="mobilePlan && showFocusChrome && !logDrawer && !chronoPulled"
              id="log-drawer-handle"
              side="right"
              :open="logDrawer"
              :label="logDrawer ? 'Close Cycle Log' : 'Open Cycle Log'"
              :unfinished="false"
              @toggle="onToggleLogDrawer"
            />
            <WtDrawerHandle
              v-if="!mobilePlan && showFocusChrome && !logOpen"
              id="log-reopen-handle"
              side="right"
              :open="false"
              label="Open Cycle Log"
              :unfinished="false"
              @toggle="logOpen = true"
            />
            <button
              v-if="mobilePlan && (chronoPulled || logDrawer) && showFocusChrome"
              type="button"
              class="wt-drawer-scrim"
              aria-label="Close drawer"
              @click="chronoPulled = false; logDrawer = false; chronoPeek = 0"
            />

            <ReviewPanel
              v-if="reviewCycle !== null"
              :cycle="reviewCycle"
              :heading="reviewHeading"
              :plan="planId"
              :goals="goals"
              :parents="parents"
              :schedule="schedule"
              :dues="dues"
              :tracks="tracks"
              :notes="reviewNotes"
              :time-zone="zone"
              :now-ms="nowMs"
              @close="onCloseReview"
              @update:cycle-outcome="onCycleOutcome"
              @append-remark="onAppendRemark"
              @remove-remark="onRemoveRemark"
              @replace-remark="onReplaceRemark"
              @finish="onFinishCycle"
              @follow-up="onReviewPunt"
              @update:state="onReviewState"
              @edit-cycle="onEditCycle"
              @plan-next="onPlanNext"
            />
          </div>
        </section>
      </div>
    </main>

    <div
      v-if="settingsOpen"
      id="settings-panel"
      class="wt-settings-layer"
    >
      <SettingsModal
        :theme="theme"
        :who="who"
        :verified-email="verifiedEmail"
        :time-zone="timeZone"
        :experiments="experiments"
        :show-experiments="devMode"
        @close="settingsOpen = false"
        @choose-theme="chooseTheme"
        @sign-out="onLogOut"
        @request-email="onEmailSubmit"
        @change-password="onPasswordSubmit"
        @update:experiments="experiments = $event"
      />
    </div>
  </div>
</template>
