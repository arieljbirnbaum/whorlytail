<script setup lang="ts">
import { ref } from "vue";
import type { PlanAccentId } from "../../src/design/tokens.ts";
import WtModalShell from "../../src/design/ui/WtModalShell.vue";
import { accentVar } from "./model.ts";
import { useReferenceStore } from "./store.ts";

const store = useReferenceStore();
const title = ref("My Plan");
const accents: ReadonlyArray<PlanAccentId> = [
  "teal",
  "emerald",
  "cobalt",
  "plum",
  "berry",
  "amber",
  "terracotta",
  "slate",
];
const selected = ref<PlanAccentId>("teal");
</script>

<template>
  <WtModalShell
    title="My Plan"
    :removable="true"
    dialog-id="story-plan-editor"
    @close="store.modal = 'none'"
    @remove="store.modal = 'delete'"
  >
    <label class="wt-stack">
      Plan title
      <input v-model="title" class="wt-field" />
    </label>
    <div class="wt-stack">
      Accent color
      <div class="wt-accent-row">
        <button
          v-for="accent in accents"
          :key="accent"
          type="button"
          class="wt-accent"
          :aria-pressed="selected === accent"
          :style="{ background: accentVar(accent) }"
          :aria-label="accent"
          @click="selected = accent"
        />
      </div>
    </div>
    <ul class="wt-track-list">
      <li>
        <span>Month</span>
        <span class="wt-track-cadence">Nov · Dec · Jan · Month</span>
      </li>
      <li>
        <span>Week</span>
        <span class="wt-track-cadence">W51 · W52 · W01 · Week</span>
      </li>
      <li>
        <span>Day</span>
        <span class="wt-track-cadence">Tue · Wed · Thu · Day</span>
      </li>
    </ul>
    <button type="button" class="wt-review-link">+ Add track</button>
  </WtModalShell>
</template>
