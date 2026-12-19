<script setup lang="ts">
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  useTemplateRef,
  watch,
} from "vue";
import type { GoalRecord, GoalState } from "../domain/goals.ts";
import {
  canFinishCycle,
  cycleNotesOf,
  findCycleMeta,
  occupantsForCycle,
  type ReviewPlanNotes,
  reviewBuckets,
  unfinishedCount,
} from "../domain/review.ts";
import type { SchedulePlacement } from "../domain/schedule.ts";
import type { WireTrackRow } from "../domain/tracks.ts";
import { formatShortInstant } from "../ui/labels.ts";
import {
  focusFirst,
  rememberFocus,
  restoreFocus,
  trapTabKey,
} from "../ui/overlay-a11y.ts";
import ReviewGoalRow from "./ReviewGoalRow.vue";

const SETTLE_MS = 420;

const props = defineProps<{
  cycle: string;
  heading: string;
  plan: string | null;
  goals: ReadonlyMap<string, GoalRecord>;
  schedule: readonly SchedulePlacement[];
  tracks: readonly WireTrackRow[];
  notes: ReviewPlanNotes;
  timeZone: string | null;
}>();

const emit = defineEmits<{
  close: [];
  "update:cycleOutcome": [cycle: string, outcome: string];
  "update:goalOutcome": [goal: string, outcome: string];
  appendRemark: [cycle: string, text: string];
  finish: [cycle: string];
  punt: [goal: string];
  "update:state": [goal: string, state: GoalState];
  jumpToPlan: [cycle: string];
}>();

const seating = ref(false);
const remarkDraft = ref("");
const panelRoot = useTemplateRef<HTMLElement>("panelRoot");
const previousFocus = rememberFocus();
let settleTimer: ReturnType<typeof setTimeout> | undefined;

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

function remarkTime(ms: number): string {
  const zone = props.timeZone;
  if (zone === null) return new Date(ms).toISOString();
  return formatShortInstant(ms, zone);
}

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

function onJumpToPlan(): void {
  emit("jumpToPlan", props.cycle);
}

function onCycleOutcome(event: Event): void {
  const field = event.target;
  if (!(field instanceof HTMLTextAreaElement)) return;
  emit("update:cycleOutcome", props.cycle, field.value);
}

function onAppendRemark(): void {
  emit("appendRemark", props.cycle, remarkDraft.value);
  remarkDraft.value = "";
}

function onPanelKey(event: KeyboardEvent): void {
  const root = panelRoot.value;
  if (root !== null) trapTabKey(event, root);
  if (event.key !== "Escape") return;
  event.preventDefault();
  onClose();
}

onMounted(() => {
  const root = panelRoot.value;
  if (root !== null) focusFirst(root);
});

onBeforeUnmount(() => {
  restoreFocus(previousFocus);
});

async function onFinishCycle(): Promise<void> {
  if (!finishReady.value || seating.value) return;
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
    ref="panelRoot"
    class="review-hud"
    :class="{ 'review-hud-seating': seating }"
    id="review-panel"
    role="dialog"
    aria-modal="true"
    :data-cycle="cycle"
    :data-plan="plan ?? undefined"
    :data-finished="cycleNotes.finished ? 'true' : undefined"
    aria-labelledby="review-heading"
    @keydown="onPanelKey"
  >
    <div class="review-toolbar">
      <div class="review-heading-block">
        <h3 id="review-heading">{{ heading }}</h3>
        <p v-if="intervalLabel.length > 0" class="review-meta">
          {{ intervalLabel }}
        </p>
      </div>
      <div class="review-toolbar-acts">
        <button
          type="button"
          id="review-jump-plan"
          class="ghost"
          @click="onJumpToPlan"
        >
          Jump to Plan
        </button>
        <button
          type="button"
          id="review-close"
          class="ghost"
          @click="onClose"
        >
          Close review
        </button>
      </div>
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

      <section class="review-remarks">
        <h4>Cycle remarks</h4>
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
        <p v-else class="empty">No remarks yet.</p>
        <form
          v-if="!cycleNotes.finished"
          class="review-remark-compose focus-cycle-remark-compose"
          @submit.prevent="onAppendRemark"
        >
          <input
            v-model="remarkDraft"
            type="text"
            aria-label="Add cycle remark"
            placeholder="Jot a remark"
          />
          <button
            type="submit"
            class="ghost"
            :disabled="remarkDraft.trim().length === 0"
          >
            Add remark
          </button>
        </form>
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
