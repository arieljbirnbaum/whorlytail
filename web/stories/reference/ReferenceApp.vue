<script setup lang="ts">
import { computed, onMounted, onUnmounted, provide } from "vue";
import { THEMES, type ThemeId } from "../../src/design/tokens.ts";
import WtBanner from "../../src/design/ui/WtBanner.vue";
import WtIcon from "../../src/design/ui/WtIcon.vue";
import WtToast from "../../src/design/ui/WtToast.vue";
import WtTopBar from "../../src/design/ui/WtTopBar.vue";
import BacklogTray from "./BacklogTray.vue";
import CalendarSurface from "./CalendarSurface.vue";
import ChronographRail from "./ChronographRail.vue";
import ConfirmDeleteModal from "./ConfirmDeleteModal.vue";
import CycleEditorModal from "./CycleEditorModal.vue";
import CycleLogRail from "./CycleLogRail.vue";
import FocusSurface from "./FocusSurface.vue";
import GoalDetailModal from "./GoalDetailModal.vue";
import type { ModalId, ScenarioId } from "./model.ts";
import PlanEditorModal from "./PlanEditorModal.vue";
import ReviewSurface from "./ReviewSurface.vue";
import SettingsModal from "./SettingsModal.vue";
import {
  applyStoreTheme,
  createReferenceStore,
  filteredTracks,
  REFERENCE_STORE_KEY,
  redo,
  setPlanVisibility,
  undo,
} from "./store.ts";
import "./reference.css";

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

function setSurface(surface: "calendar" | "focus"): void {
  store.surface = surface;
  if (surface === "calendar") store.beaconCalendar = false;
}

function chooseTheme(theme: ThemeId): void {
  applyStoreTheme(theme);
}

function themeSwatch(theme: ThemeId): string {
  if (theme === "bamboo") return "var(--wt-plan-emerald-solid)";
  if (theme === "cobalt") return "var(--wt-plan-cobalt-solid)";
  return "var(--wt-plan-teal-solid)";
}
</script>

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
            v-for="theme in THEMES"
            :key="theme.id"
            type="button"
            :aria-label="theme.label"
            :style="{ background: themeSwatch(theme.id) }"
            :data-theme-pick="theme.id"
            @click="chooseTheme(theme.id)"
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
        <CalendarSurface />
        <BacklogTray v-if="!store.layout.mobile || store.trayOpen" />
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
        <ChronographRail />
        <FocusSurface />
        <CycleLogRail
          v-if="(!store.layout.mobile && store.logOpen) || store.rightDrawer"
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
      <ReviewSurface v-else />
    </div>
    <GoalDetailModal v-if="store.modal === 'goal'" />
    <CycleEditorModal v-if="store.modal === 'cycle'" />
    <PlanEditorModal v-if="store.modal === 'plan'" />
    <SettingsModal v-if="store.modal === 'settings'" />
    <ConfirmDeleteModal v-if="store.modal === 'delete'" />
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
