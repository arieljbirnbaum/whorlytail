<script setup lang="ts">
import { computed, inject, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from "vue";
import { nextCycleForPunt } from "../domain/focus.ts";
import type { GoalState } from "../domain/goals.ts";
import AuthPanel from "../shell/AuthPanel.vue";
import DoExperimentsPanel from "../shell/DoExperimentsPanel.vue";
import FocusPanel from "../shell/FocusPanel.vue";
import GoalEditModal from "../shell/GoalEditModal.vue";
import PlanBoardLeaf from "../shell/PlanBoardLeaf.vue";
import PlanSetup from "../shell/PlanSetup.vue";
import PlansMenu from "../shell/PlansMenu.vue";
import ReviewPanel from "../shell/ReviewPanel.vue";
import TracksPanel from "../shell/TracksPanel.vue";
import TrayChrome from "../shell/TrayChrome.vue";
import type { SignUpInput } from "./contract.ts";
import { intentBusKey, uiModelKey, viewActionsKey } from "./keys.ts";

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
const noticeText = model.noticeText;
const noticeTone = model.noticeTone;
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
const reviewHeading = model.reviewHeading;
const emptyTrackTarget = model.emptyTrackTarget;
const searchMatches = model.searchMatches;
const searchFocusGoal = model.searchFocusGoal;
const canUndo = model.canUndo;
const canRedo = model.canRedo;

const passwordForm = useTemplateRef<HTMLFormElement>("passwordForm");
const emailForm = useTemplateRef<HTMLFormElement>("emailForm");
const boardLeaf = useTemplateRef<{
  ensureGoalVisible: (goal: string) => void;
} | null>("boardLeaf");
const plansMenuOpen = ref(false);
const searchOpen = ref(false);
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
const showTrayChrome = computed(() => model.planReady.value && !focusOpen.value);
const plansVersionAttr = computed(() =>
  plansVersion.value === null ? undefined : String(plansVersion.value),
);
const backlogVersionAttr = computed(() =>
  backlogVersion.value === null ? undefined : String(backlogVersion.value),
);
const zone = computed(() => timeZone.value);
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
  }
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
  passwordOpen.value = !passwordOpen.value;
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

function onHistoryKey(event: KeyboardEvent): void {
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

onMounted(() => {
  window.addEventListener("keydown", onHistoryKey);
});

onBeforeUnmount(() => {
  window.removeEventListener("keydown", onHistoryKey);
});

function onToggleSettings(): void {
  settingsOpen.value = !settingsOpen.value;
  if (settingsOpen.value) tracksOpen.value = false;
}

function onToggleTracks(): void {
  if (focusOpen.value) return;
  tracksOpen.value = !tracksOpen.value;
  if (tracksOpen.value) settingsOpen.value = false;
}

function onCloseTracks(): void {
  tracksOpen.value = false;
}

function onAddGoalFab(): void {
  bus.publish({ kind: "openGoalEdit", goal: null });
}

function onToggleSearch(): void {
  searchOpen.value = !searchOpen.value;
  if (!searchOpen.value) model.setSearchQuery("");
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
  const open = planId.value;
  const track = emptyTrackTarget.value;
  const zoneValue = zone.value;
  if (open === null || track === null || zoneValue === null) return;
  actions.value?.addCycle(open, track, zoneValue);
}

function onCloseReview(): void {
  bus.publish({ kind: "closeReview" });
}

function onCycleOutcome(cycle: string, outcome: string): void {
  model.setCycleOutcome(cycle, outcome);
}

function onGoalOutcome(goal: string, outcome: string): void {
  model.setGoalOutcome(goal, outcome);
}

function onAppendRemark(cycle: string, text: string): void {
  model.appendCycleRemark(cycle, text, Date.now());
}

function onFinishCycle(cycle: string): void {
  model.finishCycle(cycle);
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
  <div class="shell" :data-mode="mode" :data-focus="focusOpen ? 'open' : 'closed'">
    <header class="bar">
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
          @update:menu-open="plansMenuOpen = $event"
          @open-plan="onOpenPlan"
          @create-plan="onCreatePlan"
        />
        <template v-if="planVisible">
          <p class="mode-label" id="plan-mode">{{ focusLabel }}</p>
          <button
            type="button"
            id="focus-toggle"
            class="primary-act"
            :aria-pressed="focusOpen ? 'true' : 'false'"
            @click="onToggleFocus"
          >
            {{ focusToggleLabel }}
          </button>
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
            type="button"
            id="show-settings"
            class="ghost"
            @click="onToggleSettings"
          >
            Settings
          </button>
        </template>
        <p class="who" id="who">
          <template v-if="who !== null">Signed in as {{ who }}</template>
        </p>
        <button
          type="button"
          id="show-password"
          class="ghost"
          @click="onTogglePassword"
        >
          Change password
        </button>
        <button type="button" id="logout" class="ghost" @click="onLogOut">
          Log out
        </button>
      </div>
    </header>

    <p class="notice" id="notice" :role="noticeRole">{{ noticeText }}</p>

    <main class="stage">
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
          class="password-hud"
          id="password-panel"
          :hidden="!passwordOpen"
        >
          <h2 id="password-title">Account security</h2>
          <p class="password-copy">
            <template v-if="verifiedEmail !== null"
              >Verified email: {{ verifiedEmail }}</template
            >
            <template v-else
              >Add a verified email to unlock self-serve password reset.</template
            >
          </p>
          <form
            id="email-form"
            ref="emailForm"
            aria-label="Email address"
            @submit="onEmailSubmit"
          >
            <label
              >Email
              <input
                name="email"
                type="email"
                autocomplete="email"
                required
            /></label>
            <button type="submit">Send confirmation</button>
          </form>
          <form
            id="password-form"
            ref="passwordForm"
            aria-labelledby="password-title"
            @submit="onPasswordSubmit"
          >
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
            <button type="submit">Save password</button>
          </form>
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
            class="settings-hud"
            id="experiments-panel"
            :hidden="!settingsOpen"
          >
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

          <div class="scene-frame" :data-tray-dock="trayDock">
            <PlanBoardLeaf
              ref="boardLeaf"
              :bus="bus"
              :focus-open="focusOpen"
              :paint="boardPaint"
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
            </PlanBoardLeaf>

            <TrayChrome
              v-if="showTrayChrome"
              :dock="trayDock"
              :search-query="searchQuery"
              :match-count="searchMatches.length"
              :match-index="searchMatchIndex"
              :search-open="searchOpen"
              @add-goal="onAddGoalFab"
              @toggle-search="onToggleSearch"
              @update:search-query="onSearchQuery"
              @search-prev="onSearchPrev"
              @search-next="onSearchNext"
            />

            <GoalEditModal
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
              @close="onCloseReview"
              @update:cycle-outcome="onCycleOutcome"
              @update:goal-outcome="onGoalOutcome"
              @append-remark="onAppendRemark"
              @finish="onFinishCycle"
              @punt="onReviewPunt"
              @update:state="onReviewState"
            />
          </div>
        </section>
      </div>
    </main>
  </div>
</template>
