<script setup lang="ts">
import { computed, reactive, watch } from "vue";
import { resolveInstantMs } from "../domain/datetime.ts";
import type { GoalRecord } from "../domain/goals.ts";
import type { SchedulePlacement } from "../domain/schedule.ts";
import type { CycleInterval, WireTrackRow } from "../domain/tracks.ts";
import type { ViewActions } from "../ui/contract.ts";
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
}>();

const draft = reactive({ start: "", end: "" });

const place = computed(() =>
  cyclePlaceLabel({
    tracks: props.tracks,
    cycle: props.cycle,
    timeZone: props.timeZone,
  }),
);

const occupants = computed(() => {
  const rows: GoalRecord[] = [];
  for (const placement of props.schedule) {
    if (placement.cycle !== props.cycle) continue;
    const record = props.goals.get(placement.goal);
    if (record !== undefined) rows.push(record);
  }
  rows.sort((left, right) => left.title.localeCompare(right.title));
  return rows;
});

watch(
  () => [props.cycle, props.tracks, props.timeZone],
  () => {
    const found = findCycle(props.tracks, props.cycle);
    if (found === null) return;
    draft.start = toDatetimeLocalValue(
      resolveInstantMs(found.interval.startTime),
      props.timeZone,
    );
    draft.end = toDatetimeLocalValue(
      resolveInstantMs(found.interval.endTime),
      props.timeZone,
    );
  },
  { immediate: true },
);

function onApply(): void {
  const interval = intervalFromLocal(draft.start, draft.end, props.timeZone);
  if (interval === null) return;
  props.actions?.setCycleInterval(props.plan, props.cycle, interval);
}

function onStart(event: Event): void {
  const target = event.target;
  if (!(target instanceof HTMLInputElement)) return;
  draft.start = target.value;
}

function onEnd(event: Event): void {
  const target = event.target;
  if (!(target instanceof HTMLInputElement)) return;
  draft.end = target.value;
}

function findCycle(tracks: readonly WireTrackRow[], cycle: string) {
  for (const track of tracks) {
    for (const row of track.cycles) {
      if (row.cycle === cycle) return row;
    }
  }
  return null;
}

function intervalFromLocal(
  startLocal: string,
  endLocal: string,
  timeZone: string,
): CycleInterval | null {
  const startTime = wallFromLocal(startLocal, timeZone);
  const endTime = wallFromLocal(endLocal, timeZone);
  if (startTime === null || endTime === null) return null;
  return { startTime, endTime };
}

function wallFromLocal(localValue: string, timeZone: string) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(localValue)) return null;
  return {
    wall: {
      local: `${localValue}:00`,
      timeZone,
    },
  };
}

function toDatetimeLocalValue(ms: number | null, timeZone: string): string {
  if (ms === null) return "";
  try {
    const formatter = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    const parts = formatter.formatToParts(new Date(ms));
    const year = parts.find((part) => part.type === "year")?.value;
    const month = parts.find((part) => part.type === "month")?.value;
    const day = parts.find((part) => part.type === "day")?.value;
    const hour = parts.find((part) => part.type === "hour")?.value;
    const minute = parts.find((part) => part.type === "minute")?.value;
    if (
      year === undefined ||
      month === undefined ||
      day === undefined ||
      hour === undefined ||
      minute === undefined
    )
      return "";
    return `${year}-${month}-${day}T${hour}:${minute}`;
  } catch {
    return "";
  }
}
</script>

<template>
  <section class="cycle-card" id="cycle-card" aria-labelledby="cycle-card-title">
    <header class="cycle-card-header">
      <h2 id="cycle-card-title">{{ place }}</h2>
      <button type="button" class="ghost" id="cycle-card-close" @click="emit('close')">
        Close
      </button>
    </header>
    <p class="cycle-card-copy">
      Goals on this cycle, and the dates it covers. Ended cycles open Review instead.
    </p>
    <div class="cycle-card-dates">
      <label
        >Start
        <input type="datetime-local" :value="draft.start" @input="onStart"
      /></label>
      <label
        >End
        <input type="datetime-local" :value="draft.end" @input="onEnd"
      /></label>
      <button type="button" class="primary-act" @click="onApply">
        Apply dates
      </button>
    </div>
    <ul v-if="occupants.length > 0" class="cycle-card-goals">
      <li v-for="goal in occupants" :key="goal.id">
        <button type="button" class="cycle-card-goal" @click="emit('openGoal', goal.id)">
          <span
            :class="{ 'goal-title-untitled': goalTitleIsUntitled(goal.title) }"
            >{{ goalTitleLabel(goal.title) }}</span
          >
          <span class="cycle-card-state">{{ goalStateLabel(goal.state) }}</span>
        </button>
      </li>
    </ul>
    <p v-else class="cycle-card-empty">No goals on this cycle yet.</p>
  </section>
</template>
