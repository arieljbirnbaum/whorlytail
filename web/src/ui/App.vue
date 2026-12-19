<script setup lang="ts">
import {
  computed,
  inject,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  useTemplateRef,
  watch,
} from "vue";
import {
  cycleIntervalMs,
  findCyclePlacement,
  findTrackRow,
  trackOverlapsInterval,
} from "../domain/cycle-geometry.ts";
import { nextCycleForPunt } from "../domain/focus.ts";
import type { GoalState } from "../domain/goals.ts";
import type { CycleInterval } from "../domain/tracks.ts";
import { findCycleTrack } from "../domain/tracks.ts";
import AuthPanel from "../shell/AuthPanel.vue";
import CycleCard from "../shell/CycleCard.vue";
import CycleEndpointPopover from "../shell/CycleEndpointPopover.vue";
import DoExperimentsPanel from "../shell/DoExperimentsPanel.vue";
import FirstGoalPrompt from "../shell/FirstGoalPrompt.vue";
import FocusPanel from "../shell/FocusPanel.vue";
import GoalEditCard from "../shell/GoalEditCard.vue";
import type { BoardColumnRect } from "../shell/PlanBoardLeaf.vue";
import PlanBoardLeaf from "../shell/PlanBoardLeaf.vue";
import PlanSetup from "../shell/PlanSetup.vue";
import PlansMenu from "../shell/PlansMenu.vue";
import ReviewPanel from "../shell/ReviewPanel.vue";
import TracksPanel from "../shell/TracksPanel.vue";
import TrayChrome from "../shell/TrayChrome.vue";
import type { SignUpInput } from "./contract.ts";
import { intentBusKey, uiModelKey, viewActionsKey } from "./keys.ts";
import {
  consumeEscape,
  focusFirst,
  pointerInsideId,
  rememberFocus,
  restoreFocus,
  topModalHoldsPointer,
  topModalOpen,
  trapTabKey,
} from "./overlay-a11y.ts";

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
const passwordOpen = model.passwordOpen;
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
const trayDock = model.trayDock;
const searchQuery = model.searchQuery;
const searchFocusIndex = model.searchFocusIndex;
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

const passwordForm = useTemplateRef<HTMLFormElement>("passwordForm");
const emailForm = useTemplateRef<HTMLFormElement>("emailForm");
const passwordRoot = useTemplateRef<HTMLElement>("passwordRoot");
const settingsRoot = useTemplateRef<HTMLElement>("settingsRoot");
let passwordReturnFocus: HTMLElement | null = null;
let settingsReturnFocus: HTMLElement | null = null;
let cycleChromeReturnFocus: HTMLElement | null = null;
const boardLeaf = useTemplateRef<{
  ensureGoalVisible: (goal: string) => void;
} | null>("boardLeaf");
const plansMenuOpen = ref(false);
const overflowOpen = ref(false);
const inspectedCycle = ref<string | null>(null);
const endpointCycle = ref<string | null>(null);
const devMode = new URLSearchParams(window.location.search).get("dev") === "1";
const searchOpen = ref(false);
const trayChrome = useTemplateRef<{
  focusSearch: () => void;
} | null>("trayChrome");
const barRoot = useTemplateRef<HTMLElement>("barRoot");
let stopInspect: (() => void) | null = null;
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
const focusLabel = computed(() => (focusOpen.value ? "Focus" : "Plan"));
const focusToggleLabel = computed(() =>
  focusOpen.value ? "Close Focus" : "Open Focus",
);
const noticeRole = computed(() => {
  if (noticeTone.value === "clear" || noticeText.value.length === 0)
    return undefined;
  if (noticeTone.value === "error") return "alert";
  return "status";
});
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
    passwordOpen.value ||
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
const cycleCard = computed(() => {
  const cycle = inspectedCycle.value;
  const plan = planId.value;
  const timeZone = zone.value;
  if (cycle === null || plan === null || timeZone === null || focusOpen.value) {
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
const searchMatchIndex = computed(() => {
  const matches = searchMatches.value;
  if (matches.length === 0) return 0;
  return (
    ((searchFocusIndex.value % matches.length) + matches.length) %
    matches.length
  );
});

watch(planVisible, (visible) => {
  if (!visible) {
    plansMenuOpen.value = false;
    tracksOpen.value = false;
  }
});

watch(mode, (next) => {
  if (next !== "workspace") {
    plansMenuOpen.value = false;
    tracksOpen.value = false;
  }
});

watch(focusOpen, (open) => {
  if (open) {
    searchOpen.value = false;
    tracksOpen.value = false;
    inspectedCycle.value = null;
    endpointCycle.value = null;
    overflowOpen.value = false;
  }
});

watch(reviewCycle, (cycle) => {
  if (cycle === null) return;
  searchOpen.value = false;
  tracksOpen.value = false;
  inspectedCycle.value = null;
  endpointCycle.value = null;
  overflowOpen.value = false;
});

watch(passwordOpen, async (open) => {
  if (open) {
    passwordReturnFocus = rememberFocus();
    await nextTick();
    const root = passwordRoot.value;
    if (root !== null) focusFirst(root);
    return;
  }
  restoreFocus(passwordReturnFocus);
  passwordReturnFocus = null;
});

watch(settingsOpen, async (open) => {
  if (open) {
    settingsReturnFocus = rememberFocus();
    await nextTick();
    const root = settingsRoot.value;
    if (root !== null) focusFirst(root);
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
  boardLeaf.value?.ensureGoalVisible(goal);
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

function onTogglePassword(): void {
  const next = !passwordOpen.value;
  passwordOpen.value = next;
  if (next) dismissChrome("account");
}

function onPasswordKey(event: KeyboardEvent): void {
  const root = passwordRoot.value;
  if (root !== null) trapTabKey(event, root);
  if (!consumeEscape(event)) return;
  passwordOpen.value = false;
}

function onSettingsKey(event: KeyboardEvent): void {
  const root = settingsRoot.value;
  if (root !== null) trapTabKey(event, root);
  if (!consumeEscape(event)) return;
  settingsOpen.value = false;
}

function onToggleOverflow(): void {
  const next = !overflowOpen.value;
  overflowOpen.value = next;
  if (next) dismissChrome("overflow");
}

function onPasswordSubmit(event: Event): void {
  event.preventDefault();
  const form = passwordForm.value;
  if (form === null) return;
  actions.value?.changePassword(
    fieldValue(form, "currentPassword"),
    fieldValue(form, "newPassword"),
  );
}

function onEmailSubmit(event: Event): void {
  event.preventDefault();
  const form = emailForm.value;
  if (form === null) return;
  actions.value?.requestEmailChange(fieldValue(form, "email"));
}

function onOpenPlan(next: string): void {
  actions.value?.openPlan(next);
}

function onCreatePlan(name: string): void {
  actions.value?.createPlan(name);
}

function onToggleFocus(): void {
  bus.publish({ kind: "toggleFocus" });
}

function onJumpNow(): void {
  bus.publish({ kind: "jumpToNow" });
}

function onUndo(): void {
  model.undo();
}

function onRedo(): void {
  model.redo();
}

function dismissChrome(
  keep:
    | "plans"
    | "tracks"
    | "settings"
    | "account"
    | "overflow"
    | "cycle"
    | "endpoints",
): void {
  if (keep !== "plans") plansMenuOpen.value = false;
  if (keep !== "tracks") tracksOpen.value = false;
  if (keep !== "settings") settingsOpen.value = false;
  if (keep !== "account") passwordOpen.value = false;
  if (keep !== "overflow") overflowOpen.value = false;
  if (keep !== "cycle") inspectedCycle.value = null;
  if (keep !== "endpoints") endpointCycle.value = null;
}

function onPlansMenu(open: boolean): void {
  plansMenuOpen.value = open;
  if (open) dismissChrome("plans");
}

function onHistoryKey(event: KeyboardEvent): void {
  if (event.key === "Escape" && mode.value === "workspace") {
    if (topModalOpen()) return;
    const chromeOpen =
      plansMenuOpen.value ||
      overflowOpen.value ||
      passwordOpen.value ||
      settingsOpen.value ||
      tracksOpen.value ||
      inspectedCycle.value !== null ||
      endpointCycle.value !== null;
    if (chromeOpen) {
      plansMenuOpen.value = false;
      overflowOpen.value = false;
      passwordOpen.value = false;
      settingsOpen.value = false;
      tracksOpen.value = false;
      inspectedCycle.value = null;
      endpointCycle.value = null;
      return;
    }
    if (reviewCycle.value !== null) {
      model.closeReview();
      return;
    }
    if (firstGoalOpen.value) {
      model.closeFirstGoal();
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
  const bar = barRoot.value;
  if (overflowOpen.value && bar !== null && !bar.contains(target)) {
    overflowOpen.value = false;
  }
  if (tracksOpen.value) {
    const panel = document.getElementById("tracks-panel");
    if (panel !== null && !panel.contains(target)) {
      const trigger = document.getElementById("show-tracks");
      if (trigger === null || !trigger.contains(target)) tracksOpen.value = false;
    }
  }
  if (passwordOpen.value) {
    const panel = document.getElementById("password-panel");
    if (panel !== null && !panel.contains(target)) {
      const trigger = document.getElementById("show-password");
      if (trigger === null || !trigger.contains(target))
        passwordOpen.value = false;
    }
  }
  if (settingsOpen.value) {
    const panel = document.getElementById("experiments-panel");
    if (panel !== null && !panel.contains(target)) {
      const trigger = document.getElementById("show-settings");
      if (trigger === null || !trigger.contains(target))
        settingsOpen.value = false;
    }
  }
  if (reviewCycle.value !== null) {
    const panel = document.getElementById("review-panel");
    if (panel !== null && !panel.contains(target)) model.closeReview();
  }
  if (inspectedCycle.value !== null || endpointCycle.value !== null) {
    const inCard = pointerInsideId("cycle-card", target);
    const inPopover = pointerInsideId("cycle-endpoint-popover", target);
    if (!inCard && !inPopover) onCycleChromeOutside();
  }
}

onMounted(() => {
  window.addEventListener("keydown", onHistoryKey);
  window.addEventListener("pointerdown", onBarPointer);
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
  window.removeEventListener("keydown", onHistoryKey);
  window.removeEventListener("pointerdown", onBarPointer);
  stopInspect?.();
  stopInspect = null;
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

function onToggleSettings(): void {
  const next = !settingsOpen.value;
  settingsOpen.value = next;
  if (next) dismissChrome("settings");
}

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
  bus.publish({ kind: "openGoalEdit", goal });
}

function onAddGoalFab(): void {
  bus.publish({ kind: "openGoalEdit", goal: null });
}

function onCloseFirstGoal(): void {
  model.closeFirstGoal();
}

function onCreateFirstGoal(title: string): void {
  const open = planId.value;
  const current = actions.value;
  if (open === null || current === null) return;
  const goal = current.addGoal(open, title, "");
  if (goal.length > 0) model.selectedGoal.value = goal;
  model.closeFirstGoal();
}

function onRetryLoad(): void {
  actions.value?.retryLoad();
}

async function onToggleSearch(): Promise<void> {
  searchOpen.value = !searchOpen.value;
  if (!searchOpen.value) {
    model.setSearchQuery("");
    return;
  }
  await nextTick();
  trayChrome.value?.focusSearch();
}

function onCloseSearch(): void {
  searchOpen.value = false;
  model.setSearchQuery("");
}

function onSearchQuery(value: string): void {
  model.setSearchQuery(value);
}

function onSearchPrev(): void {
  model.stepSearch(-1);
}

function onSearchNext(): void {
  model.stepSearch(1);
}

function onCloseGoalEdit(): void {
  bus.publish({ kind: "closeGoalEdit" });
}

function onGoalCreated(goal: string): void {
  model.selectedGoal.value = goal;
  model.goalEdit.value = { kind: "edit", goal };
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
}

function onCycleOutcome(cycle: string, outcome: string): void {
  const open = planId.value;
  if (open === null || actions.value === null) return;
  actions.value.setCycleOutcome(open, cycle, outcome);
}

function onGoalOutcome(goal: string, outcome: string): void {
  const open = planId.value;
  if (open === null || actions.value === null) return;
  actions.value.setGoalOutcome(open, goal, outcome);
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
}

function onJumpToPlan(cycle: string): void {
  bus.publish({ kind: "closeReview" });
  bus.publish({ kind: "setFocus", open: false });
  bus.publish({ kind: "jumpToCycle", cycle });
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
    nowMs: Date.now(),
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

function fieldValue(form: HTMLFormElement, name: string): string {
  const element = form.elements.namedItem(name);
  if (
    element instanceof HTMLInputElement ||
    element instanceof HTMLTextAreaElement
  )
    return element.value;
  return "";
}
</script>

<template>
  <div
    class="shell"
    :data-mode="mode"
    :data-focus="focusOpen ? 'open' : 'closed'"
    :style="{ '--focus-chrono-tracks': String(Math.max(tracks.length, 1)) }"
  >
    <header ref="barRoot" class="bar" :data-menu="overflowOpen ? 'open' : 'closed'">
      <div class="bar-start">
        <p class="brand-mark" aria-hidden="true">W</p>
        <p class="brand">Whorlytail</p>
        <div
          class="bar-main"
          id="session-actions"
          :hidden="mode !== 'workspace'"
        >
          <PlansMenu
            v-if="planVisible"
            :plans="plans"
            :open-plan-id="openPlanId"
            :menu-open="plansMenuOpen"
            @update:menu-open="onPlansMenu"
            @open-plan="onOpenPlan"
            @create-plan="onCreatePlan"
          />
          <template v-if="planVisible">
            <p class="mode-label visually-hidden" id="plan-mode">{{ focusLabel }}</p>
            <button
              type="button"
              id="focus-toggle"
              class="primary-act"
              :aria-pressed="focusOpen ? 'true' : 'false'"
              :aria-label="focusToggleLabel"
              @click="onToggleFocus"
            >
              <span class="focus-label-long">{{ focusToggleLabel }}</span>
              <span class="focus-label-short">{{
                focusOpen ? "Close" : "Focus"
              }}</span>
            </button>
          </template>
        </div>
      </div>
      <div
        class="bar-rest"
        id="bar-overflow"
        :hidden="mode !== 'workspace'"
        :data-open="overflowOpen ? 'true' : 'false'"
      >
        <div v-if="planVisible" class="bar-tools">
          <button type="button" id="jump-now" class="ghost" @click="onJumpNow">
            Jump to now
          </button>
          <button
            type="button"
            id="undo"
            class="ghost quiet-history"
            :disabled="!canUndo"
            @click="onUndo"
          >
            Undo
          </button>
          <button
            type="button"
            id="redo"
            class="ghost quiet-history"
            :disabled="!canRedo"
            @click="onRedo"
          >
            Redo
          </button>
          <button
            type="button"
            id="show-tracks"
            class="ghost"
            :hidden="focusOpen"
            :aria-pressed="tracksOpen ? 'true' : 'false'"
            @click="onToggleTracks"
          >
            Tracks
          </button>
          <button
            v-if="devMode"
            type="button"
            id="show-settings"
            class="ghost"
            :aria-pressed="settingsOpen ? 'true' : 'false'"
            @click="onToggleSettings"
          >
            Settings
          </button>
        </div>
        <div class="bar-session">
          <p v-if="overflowOpen && who !== null" class="who-menu">
            Signed in as {{ who }}
          </p>
          <button
            type="button"
            id="show-password"
            class="ghost"
            :aria-expanded="passwordOpen ? 'true' : 'false'"
            aria-controls="password-panel"
            @click="onTogglePassword"
          >
            Account
          </button>
          <button type="button" id="logout" class="ghost" @click="onLogOut">
            Log out
          </button>
        </div>
      </div>
      <p class="who" id="who" :hidden="mode !== 'workspace'">
        <template v-if="who !== null">Signed in as {{ who }}</template>
      </p>
      <button
        v-if="mode === 'workspace'"
        type="button"
        class="ghost bar-overflow-trigger"
        :aria-expanded="overflowOpen ? 'true' : 'false'"
        aria-controls="bar-overflow"
        @click="onToggleOverflow"
      >
        Menu
      </button>
    </header>

    <div class="notice-stack" id="notice-stack">
      <p class="notice" id="notice" :role="noticeRole">
        <template v-if="noticeUndo">
          {{ noticeText }} ·
          <button
            type="button"
            id="notice-undo"
            class="notice-undo"
            @click="onUndo"
          >
            Undo
          </button>
        </template>
        <template v-else>{{ noticeText }}</template>
      </p>
      <p class="retry-row" id="retry-row" :hidden="!retryVisible">
        <button type="button" id="retry-load" class="primary-act" @click="onRetryLoad">
          Retry
        </button>
      </p>
    </div>

    <main class="stage">
      <div class="boot" id="session-boot" :hidden="mode !== 'boot'">
        <p class="boot-copy" :hidden="retryVisible">Loading Whorlytail…</p>
      </div>

      <div class="auth" id="auth" :hidden="mode !== 'auth'">
        <h1 class="auth-brand">Whorlytail</h1>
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
        <section
          ref="passwordRoot"
          class="password-hud"
          id="password-panel"
          role="dialog"
          aria-modal="true"
          aria-labelledby="password-title"
          :hidden="!passwordOpen"
          @keydown="onPasswordKey"
        >
          <header class="password-hud-header">
            <h2 id="password-title">Account</h2>
            <button
              type="button"
              class="ghost"
              @click="passwordOpen = false"
            >
              Close
            </button>
          </header>
          <p class="password-copy">
            <template v-if="verifiedEmail !== null"
              >Verified email: {{ verifiedEmail }}</template
            >
            <template v-else
              >Add a verified email to unlock self-serve password reset.</template
            >
          </p>
          <div class="password-hud-forms">
            <form
              id="email-form"
              ref="emailForm"
              aria-label="Email address"
              @submit="onEmailSubmit"
            >
              <h3>Email</h3>
              <label
                >Email
                <input
                  name="email"
                  type="email"
                  autocomplete="email"
                  required
              /></label>
              <button type="submit" class="primary-act">Send confirmation</button>
            </form>
            <form
              id="password-form"
              ref="passwordForm"
              aria-label="Change password"
              @submit="onPasswordSubmit"
            >
              <h3>Password</h3>
              <label
                >Current password
                <input
                  name="currentPassword"
                  type="password"
                  autocomplete="current-password"
                  required
              /></label>
              <label
                >New password
                <input
                  name="newPassword"
                  type="password"
                  autocomplete="new-password"
                  required
              /></label>
              <button type="submit" class="primary-act">Save password</button>
            </form>
          </div>
        </section>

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
        >
          <h2 id="plan-heading" class="visually-hidden">{{ planName }}</h2>
          <p class="saving" id="plan-saving" :hidden="planPhase !== 'saving'">
            Saving this plan…
          </p>
          <p class="saving" id="plan-loading" :hidden="planPhase !== 'loading'">
            Loading goals…
          </p>
          <section
            v-if="devMode"
            ref="settingsRoot"
            class="settings-hud"
            id="experiments-panel"
            role="dialog"
            aria-modal="true"
            aria-labelledby="settings-title"
            :hidden="!settingsOpen"
            @keydown="onSettingsKey"
          >
            <header class="settings-hud-header">
              <h2 id="settings-title">Settings</h2>
              <button
                type="button"
                class="ghost"
                @click="settingsOpen = false"
              >
                Close
              </button>
            </header>
            <DoExperimentsPanel v-model="experiments" />
          </section>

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

          <div class="scene-frame" :data-tray-dock="trayDock">
            <PlanBoardLeaf
              ref="boardLeaf"
              :bus="bus"
              :focus-open="focusOpen"
              :overlay-open="boardOverlayOpen"
              :paint="boardPaint"
              @columns="onBoardColumns"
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

            <TrayChrome
              v-if="showTrayChrome"
              ref="trayChrome"
              :dock="trayDock"
              :search-query="searchQuery"
              :match-count="searchMatches.length"
              :match-index="searchMatchIndex"
              :search-open="searchOpen"
              @add-goal="onAddGoalFab"
              @toggle-search="onToggleSearch"
              @close-search="onCloseSearch"
              @update:search-query="onSearchQuery"
              @search-prev="onSearchPrev"
              @search-next="onSearchNext"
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
              v-show="focusOpen"
              :plan="planId"
              :open="focusOpen"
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
              :bus="bus"
              :actions="actions"
              @update:selected-goal="selectedGoal = $event"
            />

            <ReviewPanel
              v-if="reviewCycle !== null"
              :cycle="reviewCycle"
              :heading="reviewHeading"
              :plan="planId"
              :goals="goals"
              :schedule="schedule"
              :tracks="tracks"
              :notes="reviewNotes"
              :time-zone="zone"
              @close="onCloseReview"
              @update:cycle-outcome="onCycleOutcome"
              @update:goal-outcome="onGoalOutcome"
              @append-remark="onAppendRemark"
              @finish="onFinishCycle"
              @jump-to-plan="onJumpToPlan"
              @punt="onReviewPunt"
              @update:state="onReviewState"
            />
          </div>
        </section>
      </div>
    </main>
  </div>
</template>
