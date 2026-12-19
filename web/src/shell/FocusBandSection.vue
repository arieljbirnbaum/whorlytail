<script setup lang="ts">
import { computed } from "vue";
import { bandKey, type DoBandView, type DoPlacement } from "../domain/do.ts";
import type { FocusMarker, FocusNeighbor } from "../domain/focus.ts";
import type { GoalRecord, GoalState } from "../domain/goals.ts";
import FocusGoalRow from "./FocusGoalRow.vue";

const props = defineProps<{
  bandView: DoBandView;
  heading: string;
  selectedGoal: string | null;
  menuGoal: string | null;
  recordOf: (goalId: string) => GoalRecord | undefined;
  blockedOf: (goalId: string) => boolean;
  markersOf: (placement: DoPlacement) => readonly FocusMarker[];
  neighborsOf: (goalId: string) => readonly FocusNeighbor[];
  dueTetherOf: (placement: DoPlacement) => string | null;
  prominentPunt: boolean;
}>();

const emit = defineEmits<{
  select: [goal: string];
  openDepth: [goal: string];
  "update:state": [goal: string, state: GoalState];
  punt: [goal: string];
  "update:menuGoal": [goal: string | null];
  followNeighbor: [goal: string];
  expand: [key: string];
}>();

const rows = computed((): readonly {
  readonly placement: DoPlacement;
  readonly record: GoalRecord;
}[] => {
  const out: { placement: DoPlacement; record: GoalRecord }[] = [];
  for (const placement of props.bandView.shown) {
    const record = props.recordOf(placement.goal);
    if (record === undefined) continue;
    out.push({ placement, record });
  }
  return out;
});
</script>

<template>
  <section class="do-band" :data-band="bandKey(bandView.band)">
    <h3 class="do-band-title">{{ heading }}</h3>
    <div class="do-rows">
      <FocusGoalRow
        v-for="row in rows"
        :key="row.placement.goal"
        :placement="row.placement"
        :record="row.record"
        :selected="selectedGoal === row.placement.goal"
        :blocked="blockedOf(row.placement.goal)"
        :markers="markersOf(row.placement)"
        :neighbors="neighborsOf(row.placement.goal)"
        :due-tether="dueTetherOf(row.placement)"
        :prominent-punt="prominentPunt"
        :menu-open="menuGoal === row.placement.goal"
        @select="emit('select', row.placement.goal)"
        @open-depth="emit('openDepth', row.placement.goal)"
        @update:state="emit('update:state', row.placement.goal, $event)"
        @punt="emit('punt', row.placement.goal)"
        @update:menu-open="
          emit('update:menuGoal', $event ? row.placement.goal : null)
        "
        @follow-neighbor="emit('followNeighbor', $event)"
      />
    </div>
    <button
      v-if="bandView.signpost !== null"
      type="button"
      class="do-signpost"
      @click="emit('expand', bandKey(bandView.band))"
    >
      {{ bandView.signpost.label }}
    </button>
  </section>
</template>
