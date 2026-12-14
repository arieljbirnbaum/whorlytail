<script setup lang="ts">
import { computed } from "vue";
import type { GoalRecord } from "../domain/goals.ts";
import type { SchedulePlacement } from "../domain/schedule.ts";

const props = defineProps<{
  cycle: string | null;
  heading: string;
  goals: ReadonlyMap<string, GoalRecord>;
  schedule: readonly SchedulePlacement[];
}>();

const emit = defineEmits<{
  close: [];
}>();

const occupants = computed((): readonly GoalRecord[] => {
  if (props.cycle === null) return [];
  const rows: GoalRecord[] = [];
  for (const placement of props.schedule) {
    if (placement.cycle !== props.cycle) continue;
    const goal = props.goals.get(placement.goal);
    if (goal !== undefined) rows.push(goal);
  }
  return rows;
});

const finished = computed(() =>
  occupants.value.filter(
    (goal) => goal.state === "completed" || goal.state === "cancelled",
  ),
);

const unfinished = computed(() =>
  occupants.value.filter(
    (goal) => goal.state === "inProgress" || goal.state === "needsAction",
  ),
);
</script>

<template>
  <section
    v-show="cycle !== null"
    class="review-panel"
    id="review-panel"
    :data-cycle="cycle ?? undefined"
  >
    <div class="review-toolbar">
      <h3 id="review-heading">{{ heading }}</h3>
      <button
        type="button"
        id="review-close"
        class="ghost"
        @click="emit('close')"
      >
        Close review
      </button>
    </div>
    <div id="review-body">
      <section class="review-bucket">
        <h4>Finished</h4>
        <p v-if="finished.length === 0" class="empty">None</p>
        <ul v-else>
          <li v-for="goal in finished" :key="goal.id">
            {{ goal.title }} ({{ goal.state }})
          </li>
        </ul>
      </section>
      <section class="review-bucket">
        <h4>Unfinished</h4>
        <p v-if="unfinished.length === 0" class="empty">None</p>
        <ul v-else>
          <li v-for="goal in unfinished" :key="goal.id">
            {{ goal.title }} ({{ goal.state }})
          </li>
        </ul>
      </section>
      <label
        >Cycle outcome
        <textarea
          aria-label="Cycle outcome"
          placeholder="Close-out note (persists when wire exists)"
        ></textarea>
      </label>
    </div>
  </section>
</template>
