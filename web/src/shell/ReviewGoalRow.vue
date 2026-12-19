<script setup lang="ts">
import {
  type GoalRecord,
  type GoalState,
  goalStates,
  isGoalState,
} from "../domain/goals.ts";
import { goalOutcomeOf, type ReviewPlanNotes } from "../domain/review.ts";
import { goalTitleIsUntitled, goalTitleLabel } from "../ui/labels.ts";

defineProps<{
  goal: GoalRecord;
  bucket: "unfinished" | "finished";
  notes: ReviewPlanNotes;
  prominentPunt: boolean;
}>();

const emit = defineEmits<{
  "update:state": [state: GoalState];
  "update:outcome": [outcome: string];
  punt: [];
}>();

const stateLabels: ReadonlyMap<GoalState, string> = new Map([
  ["needsAction", "Needs action"],
  ["inProgress", "In progress"],
  ["completed", "Completed"],
  ["cancelled", "Cancelled"],
]);

function onStateChange(event: Event): void {
  const select = event.target;
  if (!(select instanceof HTMLSelectElement)) return;
  const value = select.value;
  if (!isGoalState(value)) return;
  emit("update:state", value);
}

function onOutcomeInput(event: Event): void {
  const field = event.target;
  if (!(field instanceof HTMLTextAreaElement)) return;
  emit("update:outcome", field.value);
}
</script>

<template>
  <article
    class="review-row"
    :class="{
      'review-row-unfinished': bucket === 'unfinished',
      'review-row-finished': bucket === 'finished',
    }"
    :data-goal="goal.id"
    :data-bucket="bucket"
  >
    <div class="review-row-main">
      <label class="review-row-state">
        <span class="visually-hidden">State</span>
        <select
          class="goal-state"
          :value="goal.state"
          @change="onStateChange"
        >
          <option
            v-for="state in goalStates"
            :key="state"
            :value="state"
          >
            {{ stateLabels.get(state) }}
          </option>
        </select>
      </label>
      <p
        class="review-row-title"
        :class="{ 'goal-title-untitled': goalTitleIsUntitled(goal.title) }"
      >
        {{ goalTitleLabel(goal.title) }}
      </p>
      <button
        v-if="prominentPunt"
        type="button"
        class="focus-punt-prominent"
        @click="emit('punt')"
      >
        Punt
      </button>
    </div>
    <label class="review-goal-outcome">
      Goal outcome
      <textarea
        :value="goalOutcomeOf(notes, goal.id)"
        rows="2"
        aria-label="Goal outcome"
        placeholder="Optional note"
        @input="onOutcomeInput"
      ></textarea>
    </label>
  </article>
</template>
