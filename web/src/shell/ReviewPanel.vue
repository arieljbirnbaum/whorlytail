<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";
import { shortId } from "../domain/focus.ts";
import type { GoalRecord, GoalState } from "../domain/goals.ts";
import {
  canFinishCycle,
  cycleNotesOf,
  findCycleMeta,
  occupantsForCycle,
  reviewBuckets,
  unfinishedCount,
  type ReviewPlanNotes,
} from "../domain/review.ts";
import type { SchedulePlacement } from "../domain/schedule.ts";
import type { WireTrackRow } from "../domain/tracks.ts";
import ReviewGoalRow from "./ReviewGoalRow.vue";

const SETTLE_MS = 420;

const props = defineProps<{
  cycle: string | null;
  heading: string;
  plan: string | null;
  goals: ReadonlyMap<string, GoalRecord>;
  schedule: readonly SchedulePlacement[];
  tracks: readonly WireTrackRow[];
  notes: ReviewPlanNotes;
}>();

const emit = defineEmits<{
  close: [];
  "update:cycleOutcome": [cycle: string, outcome: string];
  "update:goalOutcome": [goal: string, outcome: string];
  appendRemark: [cycle: string, text: string];
  finish: [cycle: string];
  punt: [goal: string];
  "update:state": [goal: string, state: GoalState];
}>();

const seating = ref(false);
const remarkDraft = ref("");
let settleTimer: ReturnType<typeof setTimeout> | undefined;

const meta = computed(() => {
  if (props.cycle === null) return null;
  return findCycleMeta({ tracks: props.tracks, cycle: props.cycle });
});

const cycleNotes = computed(() => {
  if (props.cycle === null) {
    return { outcome: "", remarks: [], finished: false };
  }
  return cycleNotesOf(props.notes, props.cycle);
});

const occupants = computed((): readonly GoalRecord[] => {
  if (props.cycle === null) return [];
  return occupantsForCycle({
    cycle: props.cycle,
    schedule: props.schedule,
    goals: props.goals,
  });
});

const buckets = computed(() => reviewBuckets(occupants.value));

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
  return `${formatInstant(row.startMs)} → ${formatInstant(row.endMs)}`;
});

const trackLabel = computed((): string => {
  const row = meta.value;
  if (row === null) return "";
  return shortId(row.track);
});

watch(
  () => props.cycle,
  () => {
    seating.value = false;
    remarkDraft.value = "";
    if (settleTimer !== undefined) {
      clearTimeout(settleTimer);
      settleTimer = undefined;
    }
  },
);

function onClose(): void {
  emit("close");
}

function onCycleOutcome(event: Event): void {
  if (props.cycle === null) return;
  const field = event.target;
  if (!(field instanceof HTMLTextAreaElement)) return;
  emit("update:cycleOutcome", props.cycle, field.value);
}

function onAppendRemark(): void {
  if (props.cycle === null) return;
  emit("appendRemark", props.cycle, remarkDraft.value);
  remarkDraft.value = "";
}

async function onFinishCycle(): Promise<void> {
  if (props.cycle === null || !finishReady.value || seating.value) return;
  const cycle = props.cycle;
  emit("finish", cycle);
  seating.value = true;
  playClack();
  await nextTick();
  if (settleTimer !== undefined) clearTimeout(settleTimer);
  settleTimer = setTimeout(() => {
    settleTimer = undefined;
    seating.value = false;
    emit("close");
  }, SETTLE_MS);
}

function formatInstant(ms: number): string {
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

function playClack(): void {
  if (typeof AudioContext !== "function") return;
  try {
    const ctx = new AudioContext();
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();
    oscillator.type = "triangle";
    oscillator.frequency.value = 180;
    gain.gain.value = 0.0001;
    oscillator.connect(gain);
    gain.connect(ctx.destination);
    const now = ctx.currentTime;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.045, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.07);
    oscillator.start(now);
    oscillator.stop(now + 0.08);
    oscillator.onended = () => {
      void ctx.close();
    };
  } catch {
    /* audio optional */
  }
}
</script>

<template>
  <section
    v-show="cycle !== null"
    class="review-hud"
    :class="{ 'review-hud-seating': seating }"
    id="review-panel"
    :data-cycle="cycle ?? undefined"
    :data-plan="plan ?? undefined"
    :data-finished="cycleNotes.finished ? 'true' : undefined"
    aria-labelledby="review-heading"
  >
    <div class="review-toolbar">
      <div class="review-heading-block">
        <h3 id="review-heading">{{ heading }}</h3>
        <p v-if="intervalLabel.length > 0" class="review-meta">
          <span v-if="trackLabel.length > 0">Track {{ trackLabel }} · </span>
          {{ intervalLabel }}
        </p>
      </div>
      <button
        type="button"
        id="review-close"
        class="ghost"
        @click="onClose"
      >
        Close review
      </button>
    </div>

    <div id="review-body" class="review-body">
      <p v-if="cycleNotes.finished" class="review-finished-banner">
        Cycle finished
      </p>

      <label class="review-cycle-outcome">
        Cycle outcome
        <textarea
          id="review-cycle-outcome"
          :value="cycleNotes.outcome"
          rows="3"
          aria-label="Cycle outcome"
          placeholder="Close-out note for the next plan"
          :readonly="cycleNotes.finished"
          @input="onCycleOutcome"
        ></textarea>
      </label>

      <section class="review-bucket" data-bucket="unfinished">
        <h4>Unfinished</h4>
        <p v-if="buckets.unfinished.length === 0" class="empty">None</p>
        <div v-else class="review-rows">
          <ReviewGoalRow
            v-for="goal in buckets.unfinished"
            :key="goal.id"
            :goal="goal"
            bucket="unfinished"
            :notes="notes"
            :prominent-punt="!cycleNotes.finished"
            @update:state="emit('update:state', goal.id, $event)"
            @update:outcome="emit('update:goalOutcome', goal.id, $event)"
            @punt="emit('punt', goal.id)"
          />
        </div>
      </section>

      <section class="review-bucket" data-bucket="finished">
        <h4>Finished</h4>
        <p v-if="buckets.finished.length === 0" class="empty">None</p>
        <div v-else class="review-rows">
          <ReviewGoalRow
            v-for="goal in buckets.finished"
            :key="goal.id"
            :goal="goal"
            bucket="finished"
            :notes="notes"
            :prominent-punt="false"
            @update:state="emit('update:state', goal.id, $event)"
            @update:outcome="emit('update:goalOutcome', goal.id, $event)"
          />
        </div>
      </section>

      <section class="review-remarks">
        <h4>Cycle remarks</h4>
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
        <p v-else class="empty">No remarks yet.</p>
        <div v-if="!cycleNotes.finished" class="review-remark-compose">
          <label>
            Add remark
            <textarea
              v-model="remarkDraft"
              rows="2"
              aria-label="Add cycle remark"
              placeholder="Timestamped note from the run"
            ></textarea>
          </label>
          <button
            type="button"
            class="ghost"
            :disabled="remarkDraft.trim().length === 0"
            @click="onAppendRemark"
          >
            Append remark
          </button>
        </div>
      </section>

      <div class="review-finish-row">
        <button
          v-if="!cycleNotes.finished"
          type="button"
          id="review-finish"
          class="primary-act"
          :disabled="!finishReady || seating"
          @click="onFinishCycle"
        >
          Finish cycle
        </button>
        <p v-else class="review-finish-done">Finished — history view</p>
        <p
          v-if="!cycleNotes.finished && !finishReady"
          class="review-finish-hint"
        >
          <template v-if="openCount > 0"
            >Finish or punt remaining goals, then add a cycle outcome.</template
          >
          <template v-else>Add a cycle outcome to finish.</template>
        </p>
      </div>
    </div>
  </section>
</template>
