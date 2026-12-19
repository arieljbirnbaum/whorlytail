<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";
import {
  cycleNotesOf,
  type ReviewPlanNotes,
} from "../domain/review.ts";
import { formatShortInstant } from "../ui/labels.ts";

const props = defineProps<{
  cycle: string;
  label: string;
  notes: ReviewPlanNotes;
  timeZone: string | null;
}>();

const emit = defineEmits<{
  appendRemark: [cycle: string, text: string];
}>();

const open = ref(false);
const draft = ref("");
const draftField = ref<HTMLInputElement | null>(null);

const cycleNotes = computed(() => cycleNotesOf(props.notes, props.cycle));

const remarkCountLabel = computed((): string => {
  const count = cycleNotes.value.remarks.length;
  if (count === 0) return "";
  if (count === 1) return "1 remark";
  return `${String(count)} remarks`;
});

watch(
  () => props.cycle,
  () => {
    open.value = false;
    draft.value = "";
  },
);

async function toggleOpen(): Promise<void> {
  open.value = !open.value;
  if (!open.value) {
    draft.value = "";
    return;
  }
  await nextTick();
  draftField.value?.focus();
}

function onAppend(): void {
  const text = draft.value.trim();
  if (text.length === 0) return;
  emit("appendRemark", props.cycle, text);
  draft.value = "";
}

function remarkTime(ms: number): string {
  const zone = props.timeZone;
  if (zone === null) return new Date(ms).toISOString();
  return formatShortInstant(ms, zone);
}
</script>

<template>
  <article
    class="focus-cycle-remark-row"
    :data-cycle="cycle"
    data-row-kind="cycle-remark"
    :data-open="open ? 'true' : undefined"
  >
    <button
      type="button"
      class="focus-cycle-remark-trigger"
      :aria-expanded="open"
      @click="toggleOpen"
    >
      <span class="focus-cycle-label">{{ label }}</span>
      <span v-if="remarkCountLabel.length > 0" class="focus-cycle-remark-count">{{
        remarkCountLabel
      }}</span>
      <span class="focus-cycle-remark-jot">+ Jot a remark…</span>
    </button>
    <template v-if="open">
      <ul v-if="cycleNotes.remarks.length > 0" class="review-remark-list">
        <li
          v-for="(remark, index) in cycleNotes.remarks"
          :key="`${remark.atMs}-${index}`"
        >
          <time :datetime="new Date(remark.atMs).toISOString()">{{
            remarkTime(remark.atMs)
          }}</time>
          {{ remark.text }}
        </li>
      </ul>
      <form
        v-if="!cycleNotes.finished"
        class="focus-cycle-remark-compose"
        @submit.prevent="onAppend"
      >
        <input
          ref="draftField"
          v-model="draft"
          type="text"
          aria-label="Add cycle remark"
          placeholder="Jot a remark"
        />
        <button
          type="submit"
          class="ghost"
          :disabled="draft.trim().length === 0"
        >
          Add
        </button>
      </form>
    </template>
  </article>
</template>
