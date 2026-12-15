<script setup lang="ts">
import { computed, inject, ref, useTemplateRef, watch } from "vue";
import AuthPanel from "../shell/AuthPanel.vue";
import DoExperimentsPanel from "../shell/DoExperimentsPanel.vue";
import EditorHost from "../shell/EditorHost.vue";
import FocusPanel from "../shell/FocusPanel.vue";
import PlanBoardLeaf from "../shell/PlanBoardLeaf.vue";
import PlanSetup from "../shell/PlanSetup.vue";
import PlansMenu from "../shell/PlansMenu.vue";
import ReviewPanel from "../shell/ReviewPanel.vue";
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
const selectedGoal = model.selectedGoal;
const experiments = model.experiments;
const goals = model.goals;
const schedule = model.schedule;
const timeZone = model.timeZone;
const boardPaint = model.boardPaint;
const boardEmptyCopy = model.boardEmptyCopy;
const showBoardEmpty = model.showBoardEmpty;
const showAddTrack = model.showAddTrack;
const showAddCycle = model.showAddCycle;
const reviewHeading = model.reviewHeading;
const emptyTrackTarget = model.emptyTrackTarget;
const goalCount = model.goalCount;

const passwordForm = useTemplateRef<HTMLFormElement>("passwordForm");
const goalForm = useTemplateRef<HTMLFormElement>("goalForm");
const plansMenuOpen = ref(false);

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
const showGoalForm = computed(() => model.planReady.value && !focusOpen.value);
const plansVersionAttr = computed(() =>
  plansVersion.value === null ? undefined : String(plansVersion.value),
);
const backlogVersionAttr = computed(() =>
  backlogVersion.value === null ? undefined : String(backlogVersion.value),
);

watch(planVisible, (visible) => {
  if (!visible) plansMenuOpen.value = false;
});

watch(mode, (next) => {
  if (next !== "workspace") plansMenuOpen.value = false;
});

function onLogIn(username: string, password: string): void {
  actions.value?.logIn(username, password);
}

function onSignUp(input: SignUpInput): void {
  actions.value?.signUp(input);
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

function onToggleSettings(): void {
  settingsOpen.value = !settingsOpen.value;
}

function onAddGoal(event: Event): void {
  event.preventDefault();
  const form = goalForm.value;
  const open = planId.value;
  if (form === null || open === null) return;
  const title = fieldValue(form, "title");
  const description = fieldValue(form, "description");
  form.reset();
  actions.value?.addGoal(open, title, description);
}

function onAddTrack(): void {
  const open = planId.value;
  if (open === null) return;
  actions.value?.addTrack(open);
}

function onAddCycle(): void {
  const open = planId.value;
  const track = emptyTrackTarget.value;
  const zone = timeZone.value;
  if (open === null || track === null || zone === null) return;
  actions.value?.addCycle(open, track, zone);
}

function onCloseReview(): void {
  bus.publish({ kind: "closeReview" });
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
          @log-in="onLogIn"
          @sign-up="onSignUp"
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
          <h2 id="password-title">Change password</h2>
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

          <div class="scene-frame" data-tray-dock="bottom">
            <PlanBoardLeaf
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

            <div class="tray-chrome" id="tray-chrome" :hidden="focusOpen">
              <form
                id="goal-form"
                ref="goalForm"
                aria-label="Add goal"
                :hidden="!showGoalForm"
                @submit="onAddGoal"
              >
                <label>Title <input name="title" /></label>
                <label
                  >Description <textarea name="description"></textarea
                ></label>
                <button type="submit" class="primary-act">Add goal</button>
              </form>
            </div>

            <FocusPanel v-show="focusOpen" :goal-count="goalCount">
              <EditorHost
                :plan="planId"
                :goal-id="selectedGoal"
                :goals="goals"
                :actions="actions"
              />
            </FocusPanel>

            <ReviewPanel
              :cycle="reviewCycle"
              :heading="reviewHeading"
              :goals="goals"
              :schedule="schedule"
              @close="onCloseReview"
            />
          </div>
        </section>
      </div>
    </main>
  </div>
</template>
