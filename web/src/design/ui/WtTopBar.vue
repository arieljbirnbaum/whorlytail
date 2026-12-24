<script setup lang="ts">
import WtIcon from "./WtIcon.vue";
import WtSparkBeacon from "./WtSparkBeacon.vue";

defineProps<{
  markOpen: boolean;
  plansOpen: boolean;
  surface: "calendar" | "focus" | "review";
  canUndo: boolean;
  canRedo: boolean;
  offlineQueued: number;
  beaconCalendar: boolean;
}>();

const emit = defineEmits<{
  toggleMark: [];
  togglePlans: [];
  setSurface: [surface: "calendar" | "focus"];
  undo: [];
  redo: [];
}>();
</script>

<template>
  <header class="wt-topbar">
    <div class="wt-topbar-left">
      <button
        type="button"
        class="wt-pill wt-mark-pill"
        id="mark-trigger"
        :data-open="markOpen ? 'true' : 'false'"
        :aria-expanded="markOpen ? 'true' : 'false'"
        aria-label="App menu"
        @click="emit('toggleMark')"
      >
        <WtIcon name="mark" :size-px="18" />
        <WtIcon name="chevron" :size-px="12" class="wt-chevron" />
      </button>
      <button
        type="button"
        class="wt-pill"
        id="plans-trigger"
        :data-open="plansOpen ? 'true' : 'false'"
        :aria-expanded="plansOpen ? 'true' : 'false'"
        @click="emit('togglePlans')"
      >
        Plans
        <WtIcon name="chevron" :size-px="12" class="wt-chevron" />
      </button>
      <span v-if="offlineQueued > 0" class="wt-offline wt-offline-inline">
        <WtIcon name="offline" :size-px="12" />
        Offline · {{ offlineQueued }} queued
      </span>
    </div>
    <div class="wt-topbar-center">
      <div class="wt-seg" role="tablist" aria-label="Surface">
        <WtSparkBeacon :active="beaconCalendar">
          <button
            type="button"
            id="calendar-surface"
            :aria-pressed="surface === 'calendar'"
            @click="emit('setSurface', 'calendar')"
          >
            Calendar
          </button>
        </WtSparkBeacon>
        <button
          type="button"
          id="focus-surface"
          :aria-pressed="surface === 'focus' || surface === 'review'"
          @click="emit('setSurface', 'focus')"
        >
          Focus
        </button>
      </div>
    </div>
    <div class="wt-topbar-right">
      <button
        type="button"
        class="wt-icon-btn"
        id="undo"
        aria-label="Undo"
        :disabled="!canUndo"
        @click="emit('undo')"
      >
        <WtIcon name="undo" :size-px="16" />
      </button>
      <button
        type="button"
        class="wt-icon-btn"
        id="redo"
        aria-label="Redo"
        :disabled="!canRedo"
        @click="emit('redo')"
      >
        <WtIcon name="redo" :size-px="16" />
      </button>
    </div>
    <span v-if="offlineQueued > 0" class="wt-offline wt-offline-mobile">
      <WtIcon name="offline" :size-px="12" />
      Offline · {{ offlineQueued }} queued
    </span>
  </header>
</template>
