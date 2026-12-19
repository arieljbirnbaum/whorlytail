<script setup lang="ts">
import { computed, ref, watch } from "vue";
import {
  cycleNotesOf,
  type ReviewPlanNotes,
} from "../domain/review.ts";

const props = defineProps<{
  cycle: string;
  label: string;
  notes: ReviewPlanNotes;
}>();

const emit = defineEmits<{
  appendRemark: [cycle: string, text: string];
}>();

const draft = ref("");

const cycleNotes = computed(() => cycleNotesOf(props.notes, props.cycle));

watch(
  () => props.cycle,
  () => {
    draft.value = "";
  },
);

function onAppend(): void {
  emit("appendRemark", props.cycle, draft.value);
  draft.value = "";
}

function formatRemarkTime(ms: number): string {
  try {
    return new Intl.DateTimeFormat(undefined, {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toISOString();
  }
}
</script>

<template>
  <article
    class="focus-cycle-remark-row"
    :data-cycle="cycle"
    data-row-kind="cycle-remark"
  >
    <p class="focus-cycle-label">{{ label }}</p>
    <ul v-if="cycleNotes.remarks.length > 0" class="review-remark-list">
      <li
        v-for="(remark, index) in cycleNotes.remarks"
        :key="`${remark.atMs}-${index}`"
      >
        <time :datetime="new Date(remark.atMs).toISOString()">{{
          formatRemarkTime(remark.atMs)
        }}</time>
        {{ remark.text }}
      </li>
    </ul>
    <div v-if="!cycleNotes.finished" class="review-remark-compose">
      <label>
        Cycle remark
        <textarea
          v-model="draft"
          rows="2"
          aria-label="Add cycle remark"
          placeholder="Timestamped note from the run"
        ></textarea>
      </label>
      <button
        type="button"
        class="ghost"
        :disabled="draft.trim().length === 0"
        @click="onAppend"
      >
        Append remark
      </button>
    </div>
  </article>
</template>
