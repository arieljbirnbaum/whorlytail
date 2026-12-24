<script setup lang="ts">
import { useTemplateRef } from "vue";
import WtIcon from "./WtIcon.vue";
import WtSparkBeacon from "./WtSparkBeacon.vue";

defineProps<{
  markOpen: boolean;
  plansOpen: boolean;
  surface: "calendar" | "focus" | "review";
  canUndo: boolean;
  canRedo: boolean;
  offlineQueued: number;
  offline: boolean;
  beaconCalendar: boolean;
  beaconPlans: boolean;
}>();

const emit = defineEmits<{
  toggleMark: [];
  togglePlans: [];
  setSurface: [surface: "calendar" | "focus"];
  undo: [];
  redo: [];
}>();

const markTrigger = useTemplateRef<HTMLButtonElement>("markTrigger");
const plansTrigger = useTemplateRef<HTMLButtonElement>("plansTrigger");

defineExpose({
  markTrigger,
  plansTrigger,
});
</script>

<template>
  <header class="wt-topbar">
    <div class="wt-topbar-left">
      <button
        ref="markTrigger"
        type="button"
        class="wt-pill wt-mark-pill"
        :data-open="markOpen ? 'true' : 'false'"
        :aria-expanded="markOpen ? 'true' : 'false'"
        aria-label="App menu"
        @click="emit('toggleMark')"
      >
        <WtIcon name="mark" :size-px="18" />
        <WtIcon name="chevron" :size-px="12" class="wt-chevron" />
      </button>
      <WtSparkBeacon :active="beaconPlans">
        <button
          ref="plansTrigger"
          type="button"
          class="wt-pill"
          :data-open="plansOpen ? 'true' : 'false'"
          :aria-expanded="plansOpen ? 'true' : 'false'"
          @click="emit('togglePlans')"
        >
          Plans
          <WtIcon name="chevron" :size-px="12" class="wt-chevron" />
        </button>
      </WtSparkBeacon>
      <span
        v-if="offline || offlineQueued > 0"
        class="wt-offline wt-offline-inline"
      >
        <WtIcon name="offline" :size-px="12" />
        {{ offline ? "Offline" : "Syncing" }} · {{ offlineQueued }} queued
      </span>
    </div>
    <div class="wt-topbar-center">
      <div class="wt-seg" role="tablist" aria-label="Surface">
        <WtSparkBeacon :active="beaconCalendar">
          <button
            type="button"
            :aria-pressed="surface === 'calendar'"
            @click="emit('setSurface', 'calendar')"
          >
            Calendar
          </button>
        </WtSparkBeacon>
        <button
          type="button"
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
        aria-label="Undo"
        :disabled="!canUndo"
        @click="emit('undo')"
      >
        <WtIcon name="undo" :size-px="16" />
      </button>
      <button
        type="button"
        class="wt-icon-btn"
        aria-label="Redo"
        :disabled="!canRedo"
        @click="emit('redo')"
      >
        <WtIcon name="redo" :size-px="16" />
      </button>
    </div>
    <span
      v-if="offline || offlineQueued > 0"
      class="wt-offline wt-offline-mobile"
    >
      <WtIcon name="offline" :size-px="12" />
      {{ offline ? "Offline" : "Syncing" }} · {{ offlineQueued }} queued
    </span>
  </header>
</template>
