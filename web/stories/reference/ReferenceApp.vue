<script setup lang="ts">
import { computed, onMounted, onUnmounted, provide, ref } from "vue";
import type { GoalView } from "../../src/design/model.ts";
import BacklogTray from "../../src/design/surfaces/BacklogTray.vue";
import CalendarSurface from "../../src/design/surfaces/CalendarSurface.vue";
import ChronographRail from "../../src/design/surfaces/ChronographRail.vue";
import ConfirmDeleteModal from "../../src/design/surfaces/ConfirmDeleteModal.vue";
import CycleEditorModal from "../../src/design/surfaces/CycleEditorModal.vue";
import CycleLogRail from "../../src/design/surfaces/CycleLogRail.vue";
import FocusSurface from "../../src/design/surfaces/FocusSurface.vue";
import GoalDetailModal from "../../src/design/surfaces/GoalDetailModal.vue";
import PlanEditorModal from "../../src/design/surfaces/PlanEditorModal.vue";
import ReviewSurface from "../../src/design/surfaces/ReviewSurface.vue";
import SettingsModal from "../../src/design/surfaces/SettingsModal.vue";
import { THEMES, type ThemeId } from "../../src/design/tokens.ts";
import WtBanner from "../../src/design/ui/WtBanner.vue";
import WtIcon from "../../src/design/ui/WtIcon.vue";
import WtToast from "../../src/design/ui/WtToast.vue";
import WtTopBar from "../../src/design/ui/WtTopBar.vue";
import type { DependencyEdge } from "../../src/domain/dependencies.ts";
import type { ModalId, ScenarioId } from "./model.ts";
import {
  addLog,
  applyStoreTheme,
  calendarTracks,
  confirmDeletePlan,
  createReferenceStore,
  cycleGoalState,
  deleteGoal,
  deleteLog,
  filteredTracks,
  REFERENCE_STORE_KEY,
  readDocumentTheme,
  redo,
  selectedGoal,
  setGoalField,
  setPlanVisibility,
  undo,
  visibleGoals,
} from "./store.ts";
import "../../src/design/ui/surfaces.css";

const props = defineProps<{
  scenario: ScenarioId;
  mobile: boolean;
  nowOffscreen: boolean;
  modal: ModalId;
  trayOpen: boolean;
  markMenuOpen: boolean;
}>();

function viewportIsMobile(): boolean {
  return window.matchMedia("(max-width: 767px)").matches;
}

const store = createReferenceStore({
  scenario: props.scenario,
  mobile: props.mobile || viewportIsMobile(),
  nowOffscreen: props.nowOffscreen,
  modal: props.modal,
  trayOpen: props.trayOpen,
  markMenuOpen: props.markMenuOpen,
});

provide(REFERENCE_STORE_KEY, store);

let media: MediaQueryList | null = null;
const theme = ref<ThemeId>(readDocumentTheme());
const wrapNotes = ref("Design system finally feels cohesive.");

function syncMobile(): void {
  if (media === null) return;
  store.layout.mobile = props.mobile || media.matches;
}

onMounted(() => {
  media = window.matchMedia("(max-width: 767px)");
  syncMobile();
  media.addEventListener("change", syncMobile);
});

onUnmounted(() => {
  if (media === null) return;
  media.removeEventListener("change", syncMobile);
});

const tracks = computed(() => calendarTracks(store));
const trayGoals = computed(() => visibleGoals(store));
const trayBlocks: readonly DependencyEdge[] = [
  { blocker: "g5", blocked: "g1" },
  { blocker: "g2", blocked: "g3" },
];
const chronoUnfinishedPip = computed(() => {
  if (!store.layout.mobile || store.leftDrawer) return false;
  const visible = new Set(
    filteredTracks(store)
      .slice(-2)
      .map((track) => track.id),
  );
  return filteredTracks(store).some(
    (track) =>
      !visible.has(track.id) && track.cycles.some((cycle) => cycle.unfinished),
  );
});

const selected = computed(() => selectedGoal(store));
const parentGoal = computed((): GoalView | null => {
  const current = selected.value;
  if (current === null || current.parentId.length === 0) return null;
  const match = store.goals.find((entry) => entry.id === current.parentId);
  if (match === undefined) return null;
  return match;
});
const childGoals = computed(() => {
  const current = selected.value;
  if (current === null) return [];
  return store.goals.filter((entry) => entry.parentId === current.id);
});
const blockedBy = computed(() => {
  const match = store.goals.find((entry) => entry.id === "g5");
  if (match === undefined) return [];
  return [match];
});
const blocksGoals = computed(() => {
  const match = store.goals.find((entry) => entry.id === "g7");
  if (match === undefined) return [];
  return [match];
});

const selectedCycle = computed(() => {
  for (const track of store.tracks) {
    const cycle = track.cycles.find((entry) => entry.id === store.selectedCycleId);
    if (cycle !== undefined) {
      return { cycle, track };
    }
  }
  return null;
});

const planTracks = computed(() =>
  store.tracks
    .filter((track) => track.planId === "my-plan")
    .map((track) => ({
      label: track.label,
      cadence: `${track.scale} · ${track.label}`,
    })),
);

function setSurface(surface: "calendar" | "focus"): void {
  store.surface = surface;
  if (surface === "calendar") store.beaconCalendar = false;
}

function chooseTheme(next: ThemeId): void {
  applyStoreTheme(next);
  theme.value = next;
}

function themeSwatch(next: ThemeId): string {
  if (next === "bamboo") return "var(--wt-plan-emerald-solid)";
  if (next === "cobalt") return "var(--wt-plan-cobalt-solid)";
  return "var(--wt-plan-teal-solid)";
}

function onSelectCycle(cycleId: string): void {
  store.selectedCycleId = cycleId;
  store.modal = "cycle";
}

function onOpenGoal(goalId: string): void {
  store.selectedGoalId = goalId;
  store.modal = "goal";
}

function onAddLog(body: string): void {
  addLog(store, body);
}</script>

<template>
  <div
    class="wt-app"
    :data-mobile="store.layout.mobile ? 'true' : 'false'"
  >
    <WtTopBar
      :mark-open="store.markOpen"
      :plans-open="store.plansOpen"
      :surface="store.surface"
      :can-undo="store.undoStack.length > 0"
      :can-redo="store.redoStack.length > 0"
      :offline-queued="store.offlineQueued"
      :offline="store.offlineQueued > 0"
      :beacon-calendar="store.beaconCalendar"
      :beacon-plans="false"
      @toggle-mark="store.markOpen = !store.markOpen; store.plansOpen = false"
      @toggle-plans="store.plansOpen = !store.plansOpen; store.markOpen = false"
      @set-surface="setSurface"
      @undo="undo(store)"
      @redo="redo(store)"
    />
    <div v-if="store.markOpen" class="wt-menu">
      <p class="wt-account">ariel.j.birnbaum</p>
      <button type="button" class="wt-menu-row" @click="store.modal = 'settings'; store.markOpen = false">
        Settings
        <WtIcon name="settings" :size-px="14" />
      </button>
      <div class="wt-menu-row">
        Theme
        <span class="wt-theme-dots">
          <button
            v-for="entry in THEMES"
            :key="entry.id"
            type="button"
            :aria-label="entry.label"
            :style="{ background: themeSwatch(entry.id) }"
            :data-theme-pick="entry.id"
            @click="chooseTheme(entry.id)"
          />
        </span>
      </div>
      <button type="button" class="wt-menu-row wt-signout">Sign out</button>
    </div>
    <div v-if="store.plansOpen" class="wt-menu wt-plans-menu">
      <div v-for="plan in store.plans" :key="plan.id" class="wt-plan-row">
        <span>{{ plan.title }}</span>
        <span class="wt-vis">
          <button
            type="button"
            :aria-pressed="plan.visibility === 'show'"
            @click="setPlanVisibility(store, plan.id, 'show')"
          >
            Show
          </button>
          <button
            type="button"
            :aria-pressed="plan.visibility === 'dim'"
            @click="setPlanVisibility(store, plan.id, 'dim')"
          >
            Dim
          </button>
          <button
            type="button"
            :aria-pressed="plan.visibility === 'hide'"
            @click="setPlanVisibility(store, plan.id, 'hide')"
          >
            Hide
          </button>
        </span>
      </div>
      <button type="button" class="wt-menu-row" @click="store.modal = 'plan'">
        Edit plan
      </button>
    </div>
    <WtBanner
      v-if="store.bannerOpen"
      message="Couldn't reach server — 2 edits saved locally and waiting to sync."
      :retryable="true"
      @retry="store.bannerOpen = false"
      @dismiss="store.bannerOpen = false"
    />
    <div class="wt-stage">
      <template v-if="store.surface === 'calendar'">
        <CalendarSurface
          :tracks="tracks"
          now-label="Now · 15:30"
          :mobile="store.layout.mobile"
          :tray-open="store.trayOpen"
          :now-offscreen="store.layout.nowOffscreen"
          @select-cycle="onSelectCycle"
        />
        <BacklogTray
          v-if="!store.layout.mobile || store.trayOpen"
          :goals="trayGoals"
          :blocks="trayBlocks"
          :query="store.query"
          :tray-open="store.trayOpen"
          :mobile="store.layout.mobile"
          :plus-open="store.plusOpen"
          :beacon-plus="store.beaconPlus"
          @update:query="store.query = $event"
          @toggle-plus="store.plusOpen = !store.plusOpen; store.beaconPlus = false"
          @toggle-state="cycleGoalState(store, $event)"
          @open-goal="onOpenGoal"
        />
        <button
          v-if="store.layout.mobile && !store.trayOpen"
          type="button"
          class="wt-drawer-handle wt-drawer-right"
          aria-label="Open Backlog"
          @click="store.trayOpen = true"
        >
          <WtIcon name="chevron" :size-px="12" />
        </button>
        <button
          v-if="store.layout.mobile && store.trayOpen"
          type="button"
          class="wt-drawer-scrim"
          aria-label="Close Backlog"
          @click="store.trayOpen = false"
        />
      </template>
      <template v-else-if="store.surface === 'focus'">
        <ChronographRail
          v-if="!store.layout.mobile || store.leftDrawer"
          :tracks="tracks"
          :mobile="store.layout.mobile"
          :left-drawer="store.leftDrawer"
          :chrono-peek="store.chronoPeek"
          @update:chrono-peek="store.chronoPeek = $event"
        />
        <FocusSurface
          :goals="store.goals"
          :later-ids="['g7']"
          @toggle-state="cycleGoalState(store, $event)"
          @open-review="store.reviewFrom = 'focus'; store.surface = 'review'"
        />
        <CycleLogRail
          v-if="(!store.layout.mobile && store.logOpen) || store.rightDrawer"
          :logs="store.logs"
          :open="store.logOpen || store.rightDrawer"
          :mobile="store.layout.mobile"
          @close="store.logOpen = false; store.rightDrawer = false"
          @add-log="onAddLog"
        />
        <button
          v-if="store.layout.mobile"
          type="button"
          class="wt-drawer-handle wt-drawer-left"
          :data-open="store.leftDrawer ? 'true' : 'false'"
          :aria-label="store.leftDrawer ? 'Close Chronograph' : 'Open Chronograph'"
          @click="store.leftDrawer = !store.leftDrawer"
        >
          <WtIcon name="chevron" :size-px="12" />
          <span
            v-if="chronoUnfinishedPip"
            class="wt-drawer-pip"
            aria-hidden="true"
          />
        </button>
        <button
          v-if="store.layout.mobile && !store.rightDrawer"
          type="button"
          class="wt-drawer-handle wt-drawer-right"
          aria-label="Open Cycle Log"
          @click="store.rightDrawer = true"
        >
          <WtIcon name="chevron" :size-px="12" />
        </button>
      </template>
      <ReviewSurface
        v-else
        heading="Review · W52 Design Freeze"
        :goals="store.goals.filter((goal) => goal.id !== 'g7')"
        :logs="store.logs"
        :wrap-notes="wrapNotes"
        @back="store.surface = store.reviewFrom"
        @edit-cycle="store.modal = 'cycle'"
        @toggle-state="cycleGoalState(store, $event)"
        @add-log="onAddLog"
        @delete-log="deleteLog(store, $event)"
        @update:wrap-notes="wrapNotes = $event"
      />
    </div>
    <GoalDetailModal
      v-if="store.modal === 'goal' && selected !== null"
      :goal="selected"
      :parent="parentGoal"
      :children="childGoals"
      :blocked-by="blockedBy"
      :blocks="blocksGoals"
      plan-title="My Plan"
      previous-title="Implement Review UX"
      next-title="Fix calendar jank"
      cycle-label="Cycle · W52 · Design Freeze"
      due-label="Due · Sun Oct 25 · 02:30"
      @close="store.modal = 'none'"
      @remove="selected !== null && deleteGoal(store, selected.id)"
      @toggle-state="cycleGoalState(store, $event)"
      @update-field="(field, value) => selected !== null && setGoalField(store, selected.id, field, value)"
      @open-goal="onOpenGoal"
    />
    <CycleEditorModal
      v-if="store.modal === 'cycle'"
      :title="selectedCycle === null ? 'Alpha 1 Design Freeze' : selectedCycle.cycle.title"
      :track-label="selectedCycle === null ? 'Week' : selectedCycle.track.label"
      start="Dec 21"
      end="Dec 28"
      duration="8 days"
      @close="store.modal = 'none'"
      @remove="store.modal = 'none'"
      @review="store.surface = 'review'; store.modal = 'none'"
    />
    <PlanEditorModal
      v-if="store.modal === 'plan'"
      title="My Plan"
      accent="teal"
      :tracks="planTracks"
      @close="store.modal = 'none'"
      @remove="store.modal = 'delete'"
    />
    <SettingsModal
      v-if="store.modal === 'settings'"
      who="ariel.j.birnbaum"
      verified-email="ariel.j.birnbaum@gmx.com"
      time-zone="Europe/Berlin"
      :theme="theme"
      :show-experiments="false"
      @close="store.modal = 'none'"
      @choose-theme="chooseTheme"
      @sign-out="store.modal = 'none'"
      @request-email="store.modal = 'none'"
      @change-password="store.modal = 'none'"
    />
    <ConfirmDeleteModal
      v-if="store.modal === 'delete'"
      plan-title="My Plan"
      summary="Removes 4 tracks, 12 cycles, and 18 goals in this plan."
      @close="store.modal = 'none'"
      @confirm="confirmDeletePlan(store)"
    />
    <WtToast
      v-if="store.toast !== null"
      :message="store.toast.message"
      :undo-label="store.toast.undoLabel"
      :undoable="store.toast.undoLabel.length > 0"
      @undo="undo(store); store.toast = null"
      @dismiss="store.toast = null"
    />
  </div>
</template>
