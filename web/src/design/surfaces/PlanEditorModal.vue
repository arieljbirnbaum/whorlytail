<script setup lang="ts">
import { ref, watch } from "vue";
import { accentVar } from "../model.ts";
import type { PlanAccentId } from "../tokens.ts";
import WtModalShell from "../ui/WtModalShell.vue";

const props = defineProps<{
  title: string;
  accent: PlanAccentId;
  tracks: ReadonlyArray<{ readonly label: string; readonly cadence: string }>;
}>();

const emit = defineEmits<{
  close: [];
  remove: [];
  "update:title": [title: string];
  "update:accent": [accent: PlanAccentId];
}>();

const title = ref(props.title);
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

watch(
  () => props.title,
  (next) => {
    title.value = next;
  },
);

function onTitle(event: Event): void {
  const target = event.target;
  if (!(target instanceof HTMLInputElement)) return;
  title.value = target.value;
  emit("update:title", target.value);
}
</script>

<template>
  <WtModalShell
    :title="title"
    :removable="true"
    dialog-id="plan-editor"
    @close="emit('close')"
    @remove="emit('remove')"
  >
    <label class="wt-stack">
      Plan title
      <input class="wt-field" :value="title" @input="onTitle" />
    </label>
    <div class="wt-stack">
      Accent color
      <div class="wt-accent-row">
        <button
          v-for="entry in accents"
          :key="entry"
          type="button"
          class="wt-accent"
          :aria-pressed="accent === entry"
          :style="{ background: accentVar(entry) }"
          :aria-label="entry"
          @click="emit('update:accent', entry)"
        />
      </div>
    </div>
    <ul class="wt-track-list">
      <li v-for="track in tracks" :key="track.label">
        <span>{{ track.label }}</span>
        <span class="wt-track-cadence">{{ track.cadence }}</span>
      </li>
    </ul>
    <button type="button" class="wt-review-link">+ Add track</button>
  </WtModalShell>
</template>
