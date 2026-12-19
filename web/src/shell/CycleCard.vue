<script setup lang="ts">
import { computed } from "vue";
import { findCyclePlacement } from "../domain/cycle-geometry.ts";
import type { GoalRecord } from "../domain/goals.ts";
import type { SchedulePlacement } from "../domain/schedule.ts";
import type { WireTrackRow } from "../domain/tracks.ts";
import type { IntentBus } from "../intent/bus.ts";
import {
  formatCycleEndEndpoint,
  formatCycleEndpoint,
} from "../ui/cycle-endpoints.ts";
import {
  cyclePlaceLabel,
  goalStateLabel,
  goalTitleIsUntitled,
  goalTitleLabel,
} from "../ui/labels.ts";

const props = defineProps<{
  cycle: string;
  timeZone: string;
  tracks: readonly WireTrackRow[];
  schedule: readonly SchedulePlacement[];
  goals: ReadonlyMap<string, GoalRecord>;
  bus: IntentBus;
}>();

const emit = defineEmits<{
  close: [];
  openGoal: [goal: string];
}>();

const place = computed(() =>
  cyclePlaceLabel({
    tracks: props.tracks,
    cycle: props.cycle,
    timeZone: props.timeZone,
  }),
);

const rangeLabel = computed(() => {
  const found = findCyclePlacement(props.tracks, props.cycle);
  if (found === null) return "Dates";
  return `${formatCycleEndpoint(found.interval.startMs, props.timeZone)} → ${formatCycleEndEndpoint(found.interval.endMs, props.timeZone)}`;
});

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

function onEditDates(): void {
  props.bus.publish({ kind: "openCycleEndpoints", cycle: props.cycle });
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
    <button
      type="button"
      class="cycle-card-range"
      id="cycle-card-range"
      @click="onEditDates"
    >
      {{ rangeLabel }}
    </button>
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
