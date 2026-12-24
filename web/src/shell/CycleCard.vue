<script setup lang="ts">
import { computed, ref, watch } from "vue";
import WtModalShell from "../design/ui/WtModalShell.vue";
import {
  cycleIntervalMs,
  findCyclePlacement,
  findTrackRow,
  type MsInterval,
  sameIntervalMinutes,
  trackOverlapsInterval,
} from "../domain/cycle-geometry.ts";
import { addLocalMinutesMs, resolveInstantMs } from "../domain/datetime.ts";
import type { GoalRecord } from "../domain/goals.ts";
import type { SchedulePlacement } from "../domain/schedule.ts";
import type {
  CycleInterval,
  WireTrackRow,
} from "../domain/tracks.ts";
import type { ViewActions } from "../ui/contract.ts";
import {
  endpointDraftsFromInterval,
  exclusiveEndFromStartStyleInstant,
  intervalFromEndpointText,
  intervalFromInstants,
  intervalKeepingStoredEndpoints,
  parseCycleEndEndpoint,
  parseCycleEndpoint,
  wallInstantsForEndpoint,
} from "../ui/cycle-endpoints.ts";
import {
  cyclePlaceLabel,
  goalStateLabel,
  goalTitleIsUntitled,
  goalTitleLabel,
} from "../ui/labels.ts";

const props = defineProps<{
  cycle: string;
  plan: string;
  timeZone: string;
  tracks: readonly WireTrackRow[];
  schedule: readonly SchedulePlacement[];
  goals: ReadonlyMap<string, GoalRecord>;
  actions: ViewActions | null;
}>();

const emit = defineEmits<{
  close: [];
  openGoal: [goal: string];
  review: [];
}>();

const startText = ref("");
const endText = ref("");
const durationText = ref("");
const error = ref("");
const pulsed = ref<"start" | "end" | "duration" | "">("");
const dstChoices = ref<readonly { instantMs: number; label: string }[]>([]);
const dstField = ref<"start" | "end" | "">("");

const place = computed(() =>
  cyclePlaceLabel({
    tracks: props.tracks,
    cycle: props.cycle,
    timeZone: props.timeZone,
  }),
);

const placement = computed(() => findCyclePlacement(props.tracks, props.cycle));

function cycleInterval(): CycleInterval | null {
  for (const track of props.tracks) {
    for (const cycle of track.cycles) {
      if (cycle.cycle === props.cycle) return cycle.interval;
    }
  }
  return null;
}

const occupants = computed(() => {
  const rows: GoalRecord[] = [];
  for (const item of props.schedule) {
    if (item.cycle !== props.cycle) continue;
    const record = props.goals.get(item.goal);
    if (record !== undefined) rows.push(record);
  }
  rows.sort((left, right) => left.title.localeCompare(right.title));
  return rows;
});

watch(
  () => [props.cycle, props.tracks, props.timeZone],
  () => {
    const found = placement.value;
    const interval = cycleInterval();
    if (found === null || interval === null) return;
    const drafts = endpointDraftsFromInterval(interval, props.timeZone);
    if (drafts === null) return;
    startText.value = drafts.start;
    endText.value = drafts.end;
    durationText.value = durationLabel(found.interval);
    error.value = "";
    dstChoices.value = [];
    dstField.value = "";
  },
  { immediate: true },
);

function durationLabel(interval: MsInterval): string {
  const hours = Math.round((interval.endMs - interval.startMs) / 3_600_000);
  if (hours % 24 === 0) return `${String(hours / 24)} days`;
  return `${String(hours)} hours`;
}

function onStart(event: Event): void {
  const target = event.target;
  if (!(target instanceof HTMLInputElement)) return;
  startText.value = target.value;
}

function onEnd(event: Event): void {
  const target = event.target;
  if (!(target instanceof HTMLInputElement)) return;
  endText.value = target.value;
}

function onDuration(event: Event): void {
  const target = event.target;
  if (!(target instanceof HTMLInputElement)) return;
  durationText.value = target.value;
}

function persistFrom(field: "start" | "end" | "duration"): void {
  const choices = wallInstantsForEndpoint(
    field === "end" ? endText.value : startText.value,
    props.timeZone,
  );
  if (field !== "duration" && choices.length > 1) {
    dstChoices.value = choices;
    dstField.value = field;
    return;
  }
  applyDraft(field);
}

function applyDraft(field: "start" | "end" | "duration"): void {
  const found = placement.value;
  if (found === null) return;
  const current = cycleInterval();
  let interval =
    current === null
      ? intervalFromEndpointText({
          startText: startText.value,
          endText: endText.value,
          timeZone: props.timeZone,
        })
      : intervalKeepingStoredEndpoints({
          startText: startText.value,
          endText: endText.value,
          timeZone: props.timeZone,
          current,
        });
  if (field === "duration") {
    if (current === null) return;
    interval = intervalFromDuration(current, durationText.value);
  }
  if (interval === null) {
    error.value = "Use dates like 15 Dec 2026 · 09:00.";
    return;
  }
  commitInterval(interval, field);
}

function intervalFromDuration(
  current: CycleInterval,
  text: string,
): CycleInterval | null {
  const startMs = resolveInstantMs(current.startTime);
  if (startMs === null) return null;
  const match = /^(\d+)\s*(days?|hours?)$/i.exec(text.trim());
  if (match === null) return null;
  const amount = Number(match[1]);
  const unit = match[2];
  if (!Number.isInteger(amount) || amount < 1 || unit === undefined) return null;
  const minutes = unit.toLowerCase().startsWith("day")
    ? amount * 24 * 60
    : amount * 60;
  const endMs = addLocalMinutesMs({
    instantMs: startMs,
    minutes,
    timeZone: props.timeZone,
  });
  if (endMs === null) return null;
  return intervalFromInstants({
    startMs,
    endMs,
    timeZone: props.timeZone,
  });
}

function commitInterval(
  interval: CycleInterval,
  field: "start" | "end" | "duration",
): void {
  const found = placement.value;
  if (found === null) return;
  const row = findTrackRow(props.tracks, found.track);
  const span = cycleIntervalMs(interval);
  if (row === null || span === null) return;
  if (
    trackOverlapsInterval({
      track: row,
      interval: span,
      ignoreCycle: props.cycle,
    })
  ) {
    error.value = "Those dates overlap another cycle on this track.";
    return;
  }
  const current = cycleInterval();
  if (current !== null && sameIntervalMinutes(current, interval)) {
    error.value = "";
    dstChoices.value = [];
    dstField.value = "";
    return;
  }
  error.value = "";
  dstChoices.value = [];
  dstField.value = "";
  props.actions?.setCycleInterval(props.plan, props.cycle, interval);
  pulsed.value = field === "start" ? "end" : field === "end" ? "duration" : "end";
}

function pickDst(instantMs: number): void {
  const field = dstField.value;
  if (field === "") return;
  dstChoices.value = [];
  dstField.value = "";
  const current = cycleInterval();
  const currentMs = current === null ? null : cycleIntervalMs(current);
  const startMs =
    field === "start"
      ? instantMs
      : currentMs !== null
        ? currentMs.startMs
        : parseCycleEndpoint(startText.value, props.timeZone);
  const endChoice =
    field === "end"
      ? exclusiveEndFromStartStyleInstant(instantMs, props.timeZone)
      : currentMs !== null
        ? currentMs.endMs
        : parseCycleEndEndpoint(endText.value, props.timeZone);
  if (startMs === null || endChoice === null) {
    error.value = "Use dates like 15 Dec 2026 · 09:00.";
    return;
  }
  const interval = intervalFromInstants({
    startMs,
    endMs: endChoice,
    timeZone: props.timeZone,
  });
  if (interval === null) {
    error.value = "Use dates like 15 Dec 2026 · 09:00.";
    return;
  }
  commitInterval(interval, field);
}

function onRemove(): void {
  props.actions?.removeCycle(props.plan, props.cycle);
  emit("close");
}
</script>

<template>
  <WtModalShell
    :title="place"
    :removable="true"
    dialog-id="cycle-card"
    @close="emit('close')"
    @remove="onRemove"
  >
    <template #header>
      <strong>{{ place }}</strong>
      <button type="button" class="wt-chip" @click="emit('review')">
        Review cycle
      </button>
    </template>
    <div class="wt-chip-grid">
      <label class="wt-stack">
        Start
        <input
          id="cycle-card-range"
          class="wt-field"
          :class="{ 'wt-propagate': pulsed === 'start' }"
          :value="startText"
          aria-label="Cycle start"
          @input="onStart"
          @blur="persistFrom('start')"
        />
      </label>
      <label class="wt-stack">
        End
        <input
          class="wt-field"
          :class="{ 'wt-propagate': pulsed === 'end' }"
          :value="endText"
          aria-label="Cycle end"
          @input="onEnd"
          @blur="persistFrom('end')"
        />
      </label>
      <label class="wt-stack">
        Duration
        <input
          class="wt-field"
          :class="{ 'wt-propagate': pulsed === 'duration' }"
          :value="durationText"
          aria-label="Cycle duration"
          @input="onDuration"
          @blur="persistFrom('duration')"
        />
      </label>
    </div>
    <p v-if="error.length > 0" class="cycle-endpoint-error" role="alert">
      {{ error }}
    </p>
    <div v-if="dstChoices.length > 1" class="wt-chip-grid">
      <button
        v-for="choice in dstChoices"
        :key="choice.instantMs"
        type="button"
        class="wt-chip"
        @click="pickDst(choice.instantMs)"
      >
        {{ choice.label }}
      </button>
    </div>
    <ul v-if="occupants.length > 0" class="cycle-card-goals">
      <li v-for="goal in occupants" :key="goal.id">
        <button
          type="button"
          class="cycle-card-goal"
          @click="emit('openGoal', goal.id)"
        >
          <span
            :class="{ 'goal-title-untitled': goalTitleIsUntitled(goal.title) }"
            >{{ goalTitleLabel(goal.title) }}</span
          >
          <span class="cycle-card-state">{{ goalStateLabel(goal.state) }}</span>
        </button>
      </li>
    </ul>
    <p v-else class="cycle-card-empty">No goals on this cycle yet.</p>
  </WtModalShell>
</template>
