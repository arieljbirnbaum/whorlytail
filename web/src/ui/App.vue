<script setup lang="ts">
import {
  computed,
  inject,
  nextTick,
  onMounted,
  onUnmounted,
  ref,
  useTemplateRef,
  watch,
} from "vue";
import type { GoalView } from "../design/model.ts";
import { persistAndApplyTheme } from "../design/mount.ts";
import BacklogTray from "../design/surfaces/BacklogTray.vue";
import CalendarSurface from "../design/surfaces/CalendarSurface.vue";
import ChronographRail from "../design/surfaces/ChronographRail.vue";
import CycleEditorModal from "../design/surfaces/CycleEditorModal.vue";
import CycleLogRail from "../design/surfaces/CycleLogRail.vue";
import FocusSurface from "../design/surfaces/FocusSurface.vue";
import GoalDetailModal from "../design/surfaces/GoalDetailModal.vue";
import ReviewSurface from "../design/surfaces/ReviewSurface.vue";
import SettingsModal from "../design/surfaces/SettingsModal.vue";
import type { ThemeId } from "../design/tokens.ts";
import { restoreFocus } from "../design/ui/overlay-a11y.ts";
import WtBanner from "../design/ui/WtBanner.vue";
import WtIcon from "../design/ui/WtIcon.vue";
import WtToast from "../design/ui/WtToast.vue";
import WtTopBar from "../design/ui/WtTopBar.vue";
import { resolveInstantMs } from "../domain/datetime.ts";
import type { DependencyEdge } from "../domain/dependencies.ts";
import {
  browserPlanVisibilityStorage,
  loadPlanVisibility,
  savePlanVisibility,
} from "../persist/plan-visibility.ts";
import { browserThemeStorage, loadTheme } from "../persist/theme.ts";
import AuthPanel from "../shell/AuthPanel.vue";
import DoExperimentsPanel from "../shell/DoExperimentsPanel.vue";
import MarkMenu from "../shell/MarkMenu.vue";
import PlansMenu from "../shell/PlansMenu.vue";
import {
  type CalendarBoard,
  calendarTracksFromBoards,
  focusGoalsFromBoards,
  goalViewFromBoard,
  trayGoalsFromBoards,
} from "./calendar-live.ts";
import type { SignUpInput } from "./contract.ts";
import { intentBusKey, uiModelKey, viewActionsKey } from "./keys.ts";
import { cyclePlaceLabel, dueTetherLabel, formatNowClock } from "./labels.ts";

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
const actionsRef = injectedActions;

const mode = model.mode;
const retryVisible = model.retryVisible;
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
const queuedWrites = model.queuedWrites;
const queuedGoals = model.queuedGoals;
const canUndo = model.canUndo;
const canRedo = model.canRedo;
const experiments = model.experiments;
const timeZone = model.timeZone;
const calendarBoards = model.calendarBoards;

const theme = ref<ThemeId>(loadTheme(browserThemeStorage()));
const markMenuOpen = ref(false);
const plansMenuOpen = ref(false);
const mobile = ref(
  typeof window !== "undefined" &&
    window.matchMedia("(max-width: 767px)").matches,
);
const trayOpen = ref(!mobile.value);
const searchQuery = ref("");
const plusOpen = ref(false);
const nowMs = ref(Date.now());
const surface = ref<"calendar" | "focus" | "review">("calendar");
const selectedCycleId = ref<string | null>(null);
const selectedGoalId = ref<string | null>(null);
const modal = ref<"none" | "goal" | "cycle">("none");
const logOpen = ref(!mobile.value);
const leftDrawer = ref(false);
const rightDrawer = ref(false);
const chronoPeek = ref(0);
const wrapNotes = ref("");
const visibilityEpoch = ref(0);
const visibilityStorage = browserPlanVisibilityStorage();
const online = ref(typeof navigator === "undefined" ? true : navigator.onLine);
const authQuery = new URLSearchParams(window.location.search);
const resetToken = ref(authQuery.get("reset"));
const devMode = authQuery.get("dev") === "1";
const topBar = useTemplateRef<{
  markTrigger: HTMLButtonElement | null;
  plansTrigger: HTMLButtonElement | null;
}>("topBar");
const markTrigger = computed(() => topBar.value?.markTrigger ?? null);
const plansTrigger = computed(() => topBar.value?.plansTrigger ?? null);
const actions = computed(() => actionsRef.value);
const zone = computed(() => timeZone.value ?? "UTC");
const plansVersionAttr = computed(() =>
  plansVersion.value === null ? undefined : String(plansVersion.value),
);

let clockTimer: ReturnType<typeof setInterval> | undefined;
let media: MediaQueryList | null = null;

function visibilityOf(plan: string) {
  void visibilityEpoch.value;
  return loadPlanVisibility(plan, visibilityStorage);
}

const tracks = computed(() =>
  calendarTracksFromBoards({
    boards: calendarBoards.value,
    accents: model.planAccents.value,
    visibilityOf,
    nowMs: nowMs.value,
    timeZone: zone.value,
  }),
);
const trayGoals = computed(() =>
  trayGoalsFromBoards({
    boards: calendarBoards.value,
    queuedGoals: queuedGoals.value,
    nowMs: nowMs.value,
  }),
);
const trayBlocks = computed((): DependencyEdge[] => {
  const edges: DependencyEdge[] = [];
  for (const board of calendarBoards.value) {
    for (const edge of board.blocks) {
      edges.push(edge);
    }
  }
  return edges;
});
const focusGoals = computed(() =>
  focusGoalsFromBoards({
    boards: calendarBoards.value,
    queuedGoals: queuedGoals.value,
    nowMs: nowMs.value,
  }),
);
const nowLabel = computed(() =>
  formatNowClock({ instantMs: nowMs.value, timeZone: zone.value }),
);
const selectedBoard = computed((): CalendarBoard | null => {
  const id = selectedGoalId.value;
  if (id === null) return null;
  const board = calendarBoards.value.find((entry) => entry.goals.has(id));
  return board === undefined ? null : board;
});
const selectedGoal = computed((): GoalView | null => {
  const id = selectedGoalId.value;
  const board = selectedBoard.value;
  if (id === null || board === null) return null;
  return goalViewFromBoard({
    board,
    goalId: id,
    queued: queuedGoals.value.has(id),
    nowMs: nowMs.value,
  });
});
const selectedParent = computed((): GoalView | null => {
  const goal = selectedGoal.value;
  const board = selectedBoard.value;
  if (goal === null || board === null || goal.parentId.length === 0) return null;
  return goalViewFromBoard({
    board,
    goalId: goal.parentId,
    queued: queuedGoals.value.has(goal.parentId),
    nowMs: nowMs.value,
  });
});
const selectedChildren = computed((): readonly GoalView[] => {
  const goal = selectedGoal.value;
  const board = selectedBoard.value;
  if (goal === null || board === null) return [];
  const children: GoalView[] = [];
  for (const link of board.parents) {
    if (link.parent !== goal.id) continue;
    const child = goalViewFromBoard({
      board,
      goalId: link.child,
      queued: queuedGoals.value.has(link.child),
      nowMs: nowMs.value,
    });
    if (child !== null) children.push(child);
  }
  return children;
});
const selectedBlockedBy = computed((): readonly GoalView[] => {
  const goal = selectedGoal.value;
  const board = selectedBoard.value;
  if (goal === null || board === null) return [];
  const blockedBy: GoalView[] = [];
  for (const edge of board.blocks) {
    if (edge.blocked !== goal.id) continue;
    const blocker = goalViewFromBoard({
      board,
      goalId: edge.blocker,
      queued: queuedGoals.value.has(edge.blocker),
      nowMs: nowMs.value,
    });
    if (blocker !== null) blockedBy.push(blocker);
  }
  return blockedBy;
});
const selectedBlocks = computed((): readonly GoalView[] => {
  const goal = selectedGoal.value;
  const board = selectedBoard.value;
  if (goal === null || board === null) return [];
  const blocks: GoalView[] = [];
  for (const edge of board.blocks) {
    if (edge.blocker !== goal.id) continue;
    const blocked = goalViewFromBoard({
      board,
      goalId: edge.blocked,
      queued: queuedGoals.value.has(edge.blocked),
      nowMs: nowMs.value,
    });
    if (blocked !== null) blocks.push(blocked);
  }
  return blocks;
});
const selectedPlanTitle = computed(() => selectedBoard.value?.plan.name ?? "");
const selectedDueLabel = computed(() => {
  const goal = selectedGoal.value;
  const board = selectedBoard.value;
  if (goal === null || board === null) return "";
  const due = board.dues.find((row) => row.goal === goal.id);
  if (due === undefined) return "";
  const dueMs = resolveInstantMs(due.due);
  if (dueMs === null) return "";
  return dueTetherLabel({
    dueMs,
    nowMs: nowMs.value,
    timeZone: zone.value,
  });
});
const selectedCycleLabel = computed(() => {
  const goal = selectedGoal.value;
  const board = selectedBoard.value;
  if (goal === null || board === null) return "";
  const placement = board.schedule.find((row) => row.goal === goal.id);
  if (placement === undefined) return "";
  return cyclePlaceLabel({
    tracks: board.tracks,
    cycle: placement.cycle,
    timeZone: zone.value,
  });
});
const selectedNeighborTitles = computed(() => {
  const goal = selectedGoal.value;
  if (goal === null) return { previousTitle: "", nextTitle: "" };
  const index = trayGoals.value.findIndex((entry) => entry.id === goal.id);
  if (index < 0) return { previousTitle: "", nextTitle: "" };
  const previous = trayGoals.value[index - 1];
  const next = trayGoals.value[index + 1];
  return {
    previousTitle: previous === undefined ? "" : previous.title,
    nextTitle: next === undefined ? "" : next.title,
  };
});
const selectedCycle = computed(() => {
  const id = selectedCycleId.value;
  if (id === null) return null;
  for (const track of tracks.value) {
    const cycle = track.cycles.find((entry) => entry.id === id);
    if (cycle !== undefined) return { cycle, track };
  }
  return null;
});
const reviewHeading = computed(() => {
  const cycle = selectedCycle.value;
  if (cycle === null) return "Review";
  return `Review · ${cycle.cycle.title}`;
});

function syncMobile(): void {
  if (media === null) return;
  const next = media.matches;
  if (next && !mobile.value) {
    trayOpen.value = false;
    logOpen.value = false;
    leftDrawer.value = false;
    rightDrawer.value = false;
  }
  if (!next) {
    trayOpen.value = true;
    logOpen.value = true;
    leftDrawer.value = false;
    rightDrawer.value = false;
  }
  mobile.value = next;
}

function closeWorkspaceOverlays(): void {
  settingsOpen.value = false;
  markMenuOpen.value = false;
  plansMenuOpen.value = false;
  modal.value = "none";
}

onMounted(() => {
  media = window.matchMedia("(max-width: 767px)");
  syncMobile();
  media.addEventListener("change", syncMobile);
  clockTimer = setInterval(() => {
    nowMs.value = Date.now();
  }, 30_000);
  window.addEventListener("online", onOnline);
  window.addEventListener("offline", onOffline);
});

onUnmounted(() => {
  if (media !== null) media.removeEventListener("change", syncMobile);
  if (clockTimer !== undefined) clearInterval(clockTimer);
  window.removeEventListener("online", onOnline);
  window.removeEventListener("offline", onOffline);
});

function onOnline(): void {
  online.value = true;
}

function onOffline(): void {
  online.value = false;
}

function chooseTheme(next: ThemeId): void {
  persistAndApplyTheme(document, next);
  theme.value = next;
}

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
  closeWorkspaceOverlays();
  actions.value?.logOut();
}

function onPasswordSubmit(currentPassword: string, newPassword: string): void {
  actions.value?.changePassword(currentPassword, newPassword);
}

function onEmailSubmit(email: string): void {
  actions.value?.requestEmailChange(email);
}

function onRetryLoad(): void {
  actions.value?.retryLoad();
}

function onCreatePlan(name: string): void {
  actions.value?.createPlan(name);
}

function onOpenPlan(plan: string): void {
  actions.value?.openPlan(plan);
  plansMenuOpen.value = false;
}

function onSetVisibility(
  plan: string,
  visibility: "show" | "dim" | "hide",
): void {
  savePlanVisibility(plan, visibility, visibilityStorage);
  visibilityEpoch.value += 1;
}

function onUndo(): void {
  model.undo();
}

function onRedo(): void {
  model.redo();
}

function onSelectCycle(cycleId: string): void {
  selectedCycleId.value = cycleId;
  modal.value = "cycle";
}

function onOpenGoal(goalId: string): void {
  selectedGoalId.value = goalId;
  modal.value = "goal";
}

function ignoreGoalToggle(goalId: string): void {
  void goalId;
}

function ignoreGoalField(
  field: "title" | "description" | "outcome",
  value: string,
): void {
  void field;
  void value;
}

function ignoreLogAdd(): void {
  return;
}

function ignoreLogDelete(logId: string): void {
  void logId;
}

watch(settingsOpen, async (open) => {
  if (open) return;
  await nextTick();
  restoreFocus(markTrigger.value);
});

watch(mode, (next) => {
  if (next === "workspace") return;
  closeWorkspaceOverlays();
});
</script>

<template>
  <div
    class="shell wt-app"
    :data-mode="mode"
    :data-surface="surface"
    :data-mobile="mobile ? 'true' : 'false'"
  >
    <div v-if="mode === 'workspace'" class="bar-slot">
      <WtTopBar
        ref="topBar"
        :mark-open="markMenuOpen"
        :plans-open="plansMenuOpen"
        :surface="surface"
        :can-undo="canUndo"
        :can-redo="canRedo"
        :offline-queued="queuedWrites"
        :offline="!online"
        :beacon-calendar="false"
        :beacon-plans="false"
        @toggle-mark="markMenuOpen = !markMenuOpen; plansMenuOpen = false"
        @toggle-plans="plansMenuOpen = !plansMenuOpen; markMenuOpen = false"
        @set-surface="surface = $event"
        @undo="onUndo"
        @redo="onRedo"
      />
      <MarkMenu
        :open="markMenuOpen"
        :who="who"
        :theme="theme"
        :trigger="markTrigger"
        @close="markMenuOpen = false"
        @open-settings="settingsOpen = true; markMenuOpen = false"
        @choose-theme="chooseTheme"
        @sign-out="onLogOut"
      />
      <PlansMenu
        :plans="plans"
        :open-plan-id="openPlanId"
        :menu-open="plansMenuOpen"
        :visibility-of="visibilityOf"
        :tracks-available="false"
        :trigger="plansTrigger"
        :plan-accents="model.planAccents.value"
        @update:menu-open="plansMenuOpen = $event"
        @open-plan="onOpenPlan"
        @create-plan="onCreatePlan"
        @set-visibility="onSetVisibility"
        @open-tracks="plansMenuOpen = false"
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
        class="workspace wt-stage"
        id="workspace"
        :hidden="mode !== 'workspace'"
        :data-plans-version="plansVersionAttr"
      >
        <section
          class="scene-host"
          id="plan-detail"
          :data-plan="openPlanId ?? undefined"
        >
          <template v-if="surface === 'calendar'">
            <CalendarSurface
              :tracks="tracks"
              :now-label="nowLabel"
              :mobile="mobile"
              :tray-open="trayOpen"
              :now-offscreen="false"
              @select-cycle="onSelectCycle"
            />
            <BacklogTray
              v-if="!mobile || trayOpen"
              :goals="trayGoals"
              :blocks="trayBlocks"
              :query="searchQuery"
              :tray-open="trayOpen"
              :mobile="mobile"
              :plus-open="plusOpen"
              :beacon-plus="false"
              @update:query="searchQuery = $event"
              @toggle-plus="plusOpen = !plusOpen"
              @open-goal="onOpenGoal"
              @toggle-state="ignoreGoalToggle"
            />
            <button
              v-if="mobile && !trayOpen"
              type="button"
              class="wt-drawer-handle wt-drawer-right"
              aria-label="Open Backlog"
              @click="trayOpen = true"
            >
              <WtIcon name="chevron" :size-px="12" />
            </button>
            <button
              v-if="mobile && trayOpen"
              type="button"
              class="wt-drawer-scrim"
              aria-label="Close Backlog"
              @click="trayOpen = false"
            />
          </template>
          <template v-else-if="surface === 'focus'">
            <ChronographRail
              v-if="!mobile || leftDrawer"
              :tracks="tracks"
              :mobile="mobile"
              :left-drawer="leftDrawer"
              :chrono-peek="chronoPeek"
              @update:chrono-peek="chronoPeek = $event"
            />
            <FocusSurface
              :goals="focusGoals"
              :later-ids="[]"
              @open-review="surface = 'review'"
              @toggle-state="ignoreGoalToggle"
            />
            <CycleLogRail
              v-if="(!mobile && logOpen) || rightDrawer"
              :logs="[]"
              :open="logOpen || rightDrawer"
              :mobile="mobile"
              @close="logOpen = false; rightDrawer = false"
              @add-log="ignoreLogAdd"
            />
            <button
              v-if="mobile"
              type="button"
              class="wt-drawer-handle wt-drawer-left"
              :data-open="leftDrawer ? 'true' : 'false'"
              :aria-label="leftDrawer ? 'Close Chronograph' : 'Open Chronograph'"
              :aria-expanded="leftDrawer ? 'true' : 'false'"
              @click="leftDrawer = !leftDrawer"
            >
              <WtIcon name="chevron" :size-px="12" />
            </button>
            <button
              v-if="mobile && !rightDrawer"
              type="button"
              class="wt-drawer-handle wt-drawer-right"
              aria-label="Open Cycle Log"
              @click="rightDrawer = true"
            >
              <WtIcon name="chevron" :size-px="12" />
            </button>
            <button
              v-if="mobile && (leftDrawer || rightDrawer)"
              type="button"
              class="wt-drawer-scrim"
              aria-label="Close Focus drawer"
              @click="leftDrawer = false; rightDrawer = false"
            />
            <button
              v-if="!mobile && !logOpen"
              type="button"
              class="wt-drawer-handle wt-drawer-right"
              aria-label="Open Cycle Log"
              @click="logOpen = true"
            >
              <WtIcon name="chevron" :size-px="12" />
            </button>
          </template>
          <ReviewSurface
            v-else
            :heading="reviewHeading"
            :goals="focusGoals"
            :logs="[]"
            :wrap-notes="wrapNotes"
            @back="surface = 'focus'"
            @edit-cycle="modal = 'cycle'"
            @toggle-state="ignoreGoalToggle"
            @add-log="ignoreLogAdd"
            @delete-log="ignoreLogDelete"
            @update:wrap-notes="wrapNotes = $event"
          />
        </section>
      </div>
    </main>

    <GoalDetailModal
      v-if="modal === 'goal' && selectedGoal !== null"
      :goal="selectedGoal"
      :parent="selectedParent"
      :children="selectedChildren"
      :blocked-by="selectedBlockedBy"
      :blocks="selectedBlocks"
      :plan-title="selectedPlanTitle"
      :previous-title="selectedNeighborTitles.previousTitle"
      :next-title="selectedNeighborTitles.nextTitle"
      :cycle-label="selectedCycleLabel"
      :due-label="selectedDueLabel"
      @close="modal = 'none'"
      @remove="modal = 'none'"
      @toggle-state="ignoreGoalToggle"
      @update-field="ignoreGoalField"
      @open-goal="onOpenGoal"
    />
    <CycleEditorModal
      v-if="modal === 'cycle' && selectedCycle !== null"
      :title="selectedCycle.cycle.title"
      :track-label="selectedCycle.track.label"
      :start="selectedCycle.cycle.startLabel"
      :end="selectedCycle.cycle.endLabel"
      :duration="selectedCycle.cycle.remaining"
      @close="modal = 'none'"
      @remove="modal = 'none'"
      @review="surface = 'review'; modal = 'none'"
    />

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
        :show-experiments="devMode"
        @close="settingsOpen = false"
        @choose-theme="chooseTheme"
        @sign-out="onLogOut"
        @request-email="onEmailSubmit"
        @change-password="onPasswordSubmit"
      >
        <template #experiments>
          <DoExperimentsPanel
            :model-value="experiments"
            @update:model-value="experiments = $event"
          />
        </template>
      </SettingsModal>
    </div>
  </div>
</template>
