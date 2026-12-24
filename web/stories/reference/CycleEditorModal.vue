<script setup lang="ts">
import { ref } from "vue";
import WtIcon from "../../src/design/ui/WtIcon.vue";
import WtModalShell from "../../src/design/ui/WtModalShell.vue";
import { useReferenceStore } from "./store.ts";

const store = useReferenceStore();
const title = ref("Alpha 1 Design Freeze");
const start = ref("Dec 21");
const end = ref("Dec 28");
const duration = ref("8 days");
const pulsed = ref<"start" | "end" | "duration" | "">("");

function propagate(field: "start" | "end" | "duration"): void {
  pulsed.value = field === "start" ? "end" : field === "end" ? "duration" : "end";
}
</script>

<template>
  <WtModalShell
    title="Alpha 1 Design Freeze"
    :removable="true"
    dialog-id="story-cycle-editor"
    @close="store.modal = 'none'"
    @remove="store.modal = 'none'"
  >
    <template #header>
      <strong>Alpha 1 Design Freeze</strong>
      <button
        type="button"
        class="wt-review-link"
        @click="store.surface = 'review'; store.modal = 'none'"
      >
        Review cycle
      </button>
    </template>
    <label class="wt-stack">
      Title
      <input v-model="title" class="wt-field" />
    </label>
    <label class="wt-stack">
      Track
      <button type="button" class="wt-field wt-select">
        Week
        <WtIcon name="chevron" :size-px="12" class="wt-chevron" />
      </button>
    </label>
    <div class="wt-chip-grid">
      <label class="wt-stack">
        Start
        <input
          v-model="start"
          class="wt-field"
          :class="{ 'wt-propagate': pulsed === 'start' }"
          @change="propagate('start')"
        />
      </label>
      <label class="wt-stack">
        End
        <input
          v-model="end"
          class="wt-field"
          :class="{ 'wt-propagate': pulsed === 'end' }"
          @change="propagate('end')"
        />
      </label>
      <label class="wt-stack">
        Duration
        <input
          v-model="duration"
          class="wt-field"
          :class="{ 'wt-propagate': pulsed === 'duration' }"
          @change="propagate('duration')"
        />
      </label>
    </div>
    <div class="wt-dst">
      <p>DST fallback · 02:30 occurs twice</p>
      <div class="wt-chip-grid">
        <button type="button" class="wt-chip">CEST (+2) 1st</button>
        <button type="button" class="wt-chip">CET (+1) 2nd</button>
      </div>
    </div>
    <button type="button" class="wt-review-link">+ Add goal to cycle</button>
  </WtModalShell>
</template>
