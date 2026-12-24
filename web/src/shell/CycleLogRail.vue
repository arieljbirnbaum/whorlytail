<script setup lang="ts">
import { computed, ref, watch } from "vue";
import WtIcon from "../design/ui/WtIcon.vue";
import {
  type CycleRemark,
  cycleNotesOf,
  type ReviewPlanNotes,
} from "../domain/review.ts";
import { formatShortInstant } from "../ui/labels.ts";

const props = defineProps<{
  cycle: string | null;
  label: string;
  notes: ReviewPlanNotes;
  timeZone: string | null;
  mobile: boolean;
  open: boolean;
}>();

const emit = defineEmits<{
  close: [];
  appendRemark: [cycle: string, text: string];
  removeRemark: [cycle: string, remark: CycleRemark];
  replaceRemark: [cycle: string, previous: CycleRemark, text: string];
}>();

const draft = ref("");
const editing = ref<CycleRemark | null>(null);
const editDraft = ref("");

const notesForCycle = computed(() => {
  const cycle = props.cycle;
  if (cycle === null) return { outcome: "", remarks: [], finished: false };
  return cycleNotesOf(props.notes, cycle);
});

watch(
  () => props.cycle,
  () => {
    draft.value = "";
    editing.value = null;
    editDraft.value = "";
  },
);

function stamp(ms: number): string {
  const zone = props.timeZone;
  if (zone === null) return new Date(ms).toISOString();
  return formatShortInstant(ms, zone);
}

function submit(): void {
  const cycle = props.cycle;
  const text = draft.value.trim();
  if (cycle === null || text.length === 0) return;
  emit("appendRemark", cycle, text);
  draft.value = "";
}

function startEdit(remark: CycleRemark): void {
  editing.value = remark;
  editDraft.value = remark.text;
}

function cancelEdit(): void {
  editing.value = null;
  editDraft.value = "";
}

function onEditKey(event: KeyboardEvent): void {
  if (event.key !== "Escape") return;
  event.stopPropagation();
  cancelEdit();
}

function saveEdit(): void {
  const cycle = props.cycle;
  const previous = editing.value;
  const text = editDraft.value.trim();
  if (cycle === null || previous === null || text.length === 0) return;
  emit("replaceRemark", cycle, previous, text);
  editing.value = null;
  editDraft.value = "";
}

function removeEntry(entry: CycleRemark): void {
  const cycle = props.cycle;
  if (cycle === null) return;
  emit("removeRemark", cycle, entry);
}

function isEditing(entry: CycleRemark): boolean {
  const current = editing.value;
  if (current === null) return false;
  return current.atMs === entry.atMs && current.text === entry.text;
}
</script>

<template>
  <aside
    class="wt-log"
    id="cycle-log"
    :data-open="open ? 'true' : 'false'"
    :data-mobile="mobile ? 'true' : 'false'"
  >
    <header class="wt-log-head">
      <strong>Cycle Log</strong>
      <button
        type="button"
        class="wt-icon-btn"
        aria-label="Collapse Cycle Log"
        @click="emit('close')"
      >
        <WtIcon name="chevron" :size-px="12" class="wt-chevron" />
      </button>
    </header>
    <div class="wt-log-list">
      <p v-if="cycle === null" class="wt-empty-rail">No active cycle</p>
      <p v-else-if="notesForCycle.remarks.length === 0" class="wt-empty-rail">
        No notes yet
      </p>
      <article
        v-for="entry in notesForCycle.remarks"
        :key="`${entry.atMs}-${entry.text}`"
        class="wt-log-entry"
      >
        <header>
          <span>{{ stamp(entry.atMs) }}</span>
          <span class="wt-log-actions">
            <button
              type="button"
              class="wt-review-link"
              @click="startEdit(entry)"
            >
              Edit
            </button>
            <button
              type="button"
              class="wt-review-link"
              aria-label="Delete log entry"
              @click="removeEntry(entry)"
            >
              Remove
            </button>
          </span>
        </header>
        <form
          v-if="isEditing(entry)"
          @submit.prevent="saveEdit"
        >
          <input
            v-model="editDraft"
            class="wt-log-input"
            type="text"
            @keydown="onEditKey"
          />
        </form>
        <p v-else>{{ entry.text }}</p>
      </article>
    </div>
    <form v-if="cycle !== null" class="wt-log-form" @submit.prevent="submit">
      <input
        v-model="draft"
        class="wt-log-input"
        type="text"
        aria-label="Add cycle remark"
        placeholder="Jot a quick note…"
      />
    </form>
    <p v-if="label.length > 0" class="wt-log-cycle">{{ label }}</p>
  </aside>
</template>
