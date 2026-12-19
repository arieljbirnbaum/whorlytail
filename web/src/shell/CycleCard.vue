<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, useTemplateRef } from "vue";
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
import {
  focusFirst,
  rememberFocus,
  restoreFocus,
  trapTabKey,
} from "../ui/overlay-a11y.ts";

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

const cardRoot = useTemplateRef<HTMLElement>("cardRoot");
const previousFocus = rememberFocus();

function onCardKey(event: KeyboardEvent): void {
  const root = cardRoot.value;
  if (root !== null) trapTabKey(event, root);
  if (event.key !== "Escape") return;
  event.preventDefault();
  emit("close");
}

onMounted(() => {
  const root = cardRoot.value;
  if (root !== null) focusFirst(root);
});

onBeforeUnmount(() => {
  restoreFocus(previousFocus);
});
</script>

<template>
  <section
    ref="cardRoot"
    class="cycle-card"
    id="cycle-card"
    role="dialog"
    aria-modal="true"
    aria-labelledby="cycle-card-title"
    @keydown="onCardKey"
  >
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
