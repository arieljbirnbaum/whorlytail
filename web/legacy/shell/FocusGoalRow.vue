<script setup lang="ts">
import { bandKey, type DoPlacement } from "../domain/do.ts";
import type { GoalRecord, GoalState } from "../domain/goals.ts";
import type { ParentLink } from "../domain/parents.ts";

defineProps<{
  placement: DoPlacement;
  record: GoalRecord;
  draftTitle: string;
  draftDescription: string;
  blocked: boolean;
  requirementRows: readonly { blocker: string; title: string }[];
  requirementCandidates: readonly GoalRecord[];
  requirementPick: string;
  parent: ParentLink | undefined;
  parentSummary: string;
  parentCandidates: readonly GoalRecord[];
  parentPick: string;
  markerText: string;
}>();

const emit = defineEmits<{
  "update:draftTitle": [value: string];
  "update:draftDescription": [value: string];
  focusTitle: [];
  focusDescription: [];
  blurTitle: [];
  blurDescription: [];
  stateChange: [state: GoalState];
  "update:requirementPick": [value: string];
  addRequirement: [];
  removeRequirement: [blocker: string];
  "update:parentPick": [value: string];
  setParent: [];
  unsetParent: [];
  remove: [];
}>();

const stateOptions: readonly {
  readonly value: GoalState;
  readonly label: string;
}[] = [
  { value: "needsAction", label: "Needs action" },
  { value: "inProgress", label: "In progress" },
  { value: "completed", label: "Completed" },
  { value: "cancelled", label: "Cancelled" },
];
</script>

<template>
  <article
    class="goal"
    :data-goal="placement.goal"
    :data-band="bandKey(placement.band)"
    :data-prominence="placement.prominence"
    :data-row-kind="placement.rowKind"
    :data-overdue="placement.overdue ? 'true' : undefined"
    :data-current-cycle="placement.inCurrentCycle ? 'true' : undefined"
    :data-blocked="blocked ? 'true' : undefined"
  >
    <label
      >Title
      <input
        class="goal-title"
        type="text"
        :value="draftTitle"
        @focus="emit('focusTitle')"
        @input="
          emit('update:draftTitle', ($event.target as HTMLInputElement).value)
        "
        @blur="emit('blurTitle')"
    /></label>
    <label
      >Description
      <textarea
        class="goal-description"
        :value="draftDescription"
        @focus="emit('focusDescription')"
        @input="
          emit(
            'update:draftDescription',
            ($event.target as HTMLTextAreaElement).value,
          )
        "
        @blur="emit('blurDescription')"
      ></textarea
    ></label>
    <label
      >State
      <select
        class="goal-state"
        :value="record.state"
        @change="
          emit(
            'stateChange',
            ($event.target as HTMLSelectElement).value as GoalState,
          )
        "
      >
        <option
          v-for="option in stateOptions"
          :key="option.value"
          :value="option.value"
        >
          {{ option.label }}
        </option>
      </select></label
    >
    <p class="goal-markers" :hidden="markerText.length === 0">
      {{ markerText }}
    </p>
    <ul
      class="goal-requirements"
      aria-label="Requirements"
      :hidden="requirementRows.length === 0"
    >
      <li
        v-for="row in requirementRows"
        :key="row.blocker"
        class="goal-requirement"
      >
        <span>{{ row.title }}</span>
        <button type="button" @click="emit('removeRequirement', row.blocker)">
          Remove requirement
        </button>
      </li>
    </ul>
    <label
      >Required goal
      <select
        class="goal-required"
        :value="requirementPick"
        @change="
          emit(
            'update:requirementPick',
            ($event.target as HTMLSelectElement).value,
          )
        "
      >
        <option
          v-for="goal in requirementCandidates"
          :key="goal.id"
          :value="goal.id"
        >
          {{ goal.title }}
        </option>
      </select></label
    >
    <button type="button" @click="emit('addRequirement')">
      Add requirement
    </button>
    <p
      class="goal-parent"
      :data-parent="parent?.parent"
      :hidden="parent === undefined"
    >
      {{ parentSummary }}
    </p>
    <label
      >Parent goal
      <select
        class="goal-parent-pick"
        :value="parentPick"
        @change="
          emit('update:parentPick', ($event.target as HTMLSelectElement).value)
        "
      >
        <option
          v-for="goal in parentCandidates"
          :key="goal.id"
          :value="goal.id"
        >
          {{ goal.title }}
        </option>
      </select></label
    >
    <button type="button" @click="emit('setParent')">Set parent</button>
    <button
      type="button"
      :hidden="parent === undefined"
      @click="emit('unsetParent')"
    >
      Unset parent
    </button>
    <button type="button" @click="emit('remove')">Remove</button>
  </article>
</template>
