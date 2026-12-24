<script setup lang="ts">
import { computed, ref, watch } from "vue";
import WtIcon from "../design/ui/WtIcon.vue";
import WtStateGlyph from "../design/ui/WtStateGlyph.vue";
import type { GoalRecord, GoalState } from "../domain/goals.ts";
import { isFinished } from "../domain/goals.ts";
import type { ParentLink } from "../domain/parents.ts";
import {
  type CycleRemark,
  canFinishCycle,
  cycleNotesOf,
  findCycleMeta,
  occupantsForCycle,
  type ReviewPlanNotes,
  reviewBuckets,
  reviewOccupantLines,
  unfinishedCount,
} from "../domain/review.ts";
import type { DueRow, SchedulePlacement } from "../domain/schedule.ts";
import type { WireTrackRow } from "../domain/tracks.ts";
import { goalGlyphState, nextGlyphDomainState } from "../ui/glyph.ts";
import { formatShortInstant, goalTitleLabel } from "../ui/labels.ts";

const props = defineProps<{
  cycle: string;
  heading: string;
  plan: string | null;
  goals: ReadonlyMap<string, GoalRecord>;
  parents: readonly ParentLink[];
  schedule: readonly SchedulePlacement[];
  dues: readonly DueRow[];
  tracks: readonly WireTrackRow[];
  notes: ReviewPlanNotes;
  timeZone: string | null;
  nowMs: number;
}>();

const emit = defineEmits<{
  close: [];
  "update:cycleOutcome": [cycle: string, outcome: string];
  appendRemark: [cycle: string, text: string];
  removeRemark: [cycle: string, remark: CycleRemark];
  replaceRemark: [cycle: string, previous: CycleRemark, text: string];
  finish: [cycle: string];
  followUp: [goal: string];
  "update:state": [goal: string, state: GoalState];
  editCycle: [cycle: string];
  planNext: [cycle: string];
}>();

const draft = ref("");
const editing = ref<CycleRemark | null>(null);
const editDraft = ref("");

const meta = computed(() =>
  findCycleMeta({ tracks: props.tracks, cycle: props.cycle }),
);

const cycleNotes = computed(() => cycleNotesOf(props.notes, props.cycle));

const occupants = computed((): readonly GoalRecord[] =>
  occupantsForCycle({
    cycle: props.cycle,
    schedule: props.schedule,
    goals: props.goals,
  }),
);

const buckets = computed(() => reviewBuckets(occupants.value));

const occupantLines = computed(() =>
  reviewOccupantLines({
    occupants: occupants.value,
    parents: props.parents,
  }),
);

const openCount = computed(() => unfinishedCount(occupants.value));

const finishReady = computed(() =>
  canFinishCycle({
    outcome: cycleNotes.value.outcome,
    unfinishedCount: openCount.value,
    alreadyFinished: cycleNotes.value.finished,
  }),
);

const intervalLabel = computed((): string => {
  const row = meta.value;
  if (row === null) return "";
  if (row.startMs === null || row.endMs === null) return "";
  const zone = props.timeZone;
  if (zone === null) return "";
  return `${formatShortInstant(row.startMs, zone)} → ${formatShortInstant(row.endMs, zone)}`;
});

watch(
  () => props.cycle,
  () => {
    draft.value = "";
    editing.value = null;
    editDraft.value = "";
  },
);

function remarkTime(ms: number): string {
  const zone = props.timeZone;
  if (zone === null) return new Date(ms).toISOString();
  return formatShortInstant(ms, zone);
}

function onCycleOutcome(event: Event): void {
  const field = event.target;
  if (!(field instanceof HTMLTextAreaElement)) return;
  emit("update:cycleOutcome", props.cycle, field.value);
}

function submitLog(): void {
  const text = draft.value.trim();
  if (text.length === 0 || cycleNotes.value.finished) return;
  emit("appendRemark", props.cycle, text);
  draft.value = "";
}

function startEdit(remark: CycleRemark): void {
  editing.value = remark;
  editDraft.value = remark.text;
}

function saveEdit(): void {
  const previous = editing.value;
  const text = editDraft.value.trim();
  if (previous === null || text.length === 0) return;
  emit("replaceRemark", props.cycle, previous, text);
  editing.value = null;
  editDraft.value = "";
}

function isEditing(entry: CycleRemark): boolean {
  const current = editing.value;
  if (current === null) return false;
  return current.atMs === entry.atMs && current.text === entry.text;
}

function toggleGoal(goal: GoalRecord): void {
  emit("update:state", goal.id, nextGlyphDomainState(goal.state));
}

function onFinish(): void {
  if (!finishReady.value) return;
  emit("finish", props.cycle);
}

function onPlanNext(): void {
  if (!finishReady.value) return;
  emit("planNext", props.cycle);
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
</script>

<template>
  <section
    class="wt-review"
    id="review-panel"
    :data-cycle="cycle"
    :data-plan="plan ?? undefined"
    :data-finished="cycleNotes.finished ? 'true' : undefined"
    aria-labelledby="review-heading"
  >
    <header class="wt-review-head">
      <button type="button" class="wt-back" id="review-back" @click="emit('close')">
        <WtIcon name="back" :size-px="14" />
        Back
      </button>
      <strong id="review-heading">{{ heading }}</strong>
      <button
        type="button"
        class="wt-review-link"
        id="review-edit-cycle"
        @click="emit('editCycle', cycle)"
      >
        Edit cycle
      </button>
    </header>
    <p v-if="intervalLabel.length > 0" class="review-meta">{{ intervalLabel }}</p>
    <div class="wt-review-grid">
      <div class="wt-review-goals">
        <article class="wt-review-card">
          <div
            v-for="line in occupantLines"
            :key="line.goal.id"
            class="wt-review-goal"
            :data-child="line.depth > 0 ? 'true' : 'false'"
            :data-goal="line.goal.id"
            :style="{
              paddingLeft: line.depth > 0 ? `${12 + line.depth * 14}px` : '0px',
            }"
          >
            <WtStateGlyph
              :state="goalGlyphState({ record: line.goal, dues, nowMs })"
              @toggle="toggleGoal(line.goal)"
            />
            <span>{{ goalTitleLabel(line.goal.title) }}</span>
            <button
              v-if="!isFinished(line.goal.state) && !cycleNotes.finished"
              type="button"
              class="wt-follow"
              @click="emit('followUp', line.goal.id)"
            >
              Create follow-up…
            </button>
          </div>
          <p v-if="occupants.length === 0" class="empty">No goals in this cycle.</p>
        </article>
        <h3>Log entries</h3>
        <article
          v-for="entry in cycleNotes.remarks"
          :key="`${entry.atMs}-${entry.text}`"
          class="wt-log-row"
        >
          <header>
            <span>{{ remarkTime(entry.atMs) }}</span>
            <span class="wt-log-actions">
              <button
                v-if="!cycleNotes.finished"
                type="button"
                class="wt-review-link"
                @click="startEdit(entry)"
              >
                Edit
              </button>
              <button
                v-if="!cycleNotes.finished"
                type="button"
                class="wt-review-link"
                aria-label="Delete log entry"
                @click="emit('removeRemark', cycle, entry)"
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
        <form v-if="!cycleNotes.finished" @submit.prevent="submitLog">
          <input
            v-model="draft"
            class="wt-log-input"
            type="text"
            aria-label="Add cycle remark"
            placeholder="Add log entry…"
          />
        </form>
      </div>
      <label class="wt-wrap-notes">
        Cycle wrap-up notes
        <textarea
          id="review-cycle-outcome"
          class="wt-area"
          :value="cycleNotes.outcome"
          aria-label="Cycle outcome"
          :readonly="cycleNotes.finished"
          @input="onCycleOutcome"
        />
      </label>
    </div>
    <footer class="wt-review-foot">
      <span />
      <div class="wt-review-actions">
        <button
          type="button"
          class="wt-btn"
          data-kind="ghost"
          id="review-finish"
          :disabled="!finishReady"
          @click="onFinish"
        >
          Close cycle
        </button>
        <button
          type="button"
          class="wt-btn"
          data-kind="primary"
          id="review-plan-next"
          :disabled="!finishReady"
          @click="onPlanNext"
        >
          Close & plan next
        </button>
      </div>
    </footer>
    <p class="visually-hidden">{{ buckets.unfinished.length }} unfinished</p>
  </section>
</template>
