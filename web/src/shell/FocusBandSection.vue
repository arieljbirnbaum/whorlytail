<script setup lang="ts">
import { bandKey, type DoBandView } from "../domain/do.ts";
import type { GoalRecord, GoalState } from "../domain/goals.ts";
import type { ParentLink } from "../domain/parents.ts";
import FocusGoalRow from "./FocusGoalRow.vue";

defineProps<{
  bandView: DoBandView;
  heading: string;
  recordOf: (goalId: string) => GoalRecord | undefined;
  draftOf: (goalId: string) => { title: string; description: string };
  isBlocked: (goalId: string) => boolean;
  requirementRows: (
    goalId: string,
  ) => readonly { blocker: string; title: string }[];
  requirementCandidates: (goalId: string) => readonly GoalRecord[];
  requirementPickOf: (goalId: string) => string;
  parentLinkOf: (goalId: string) => ParentLink | undefined;
  parentSummaryOf: (goalId: string) => string;
  parentCandidatesOf: (goalId: string) => readonly GoalRecord[];
  parentPickOf: (goalId: string) => string;
  markerTextOf: (placement: DoBandView["shown"][number]) => string;
}>();

const emit = defineEmits<{
  expand: [key: string];
  "update:draftTitle": [goalId: string, value: string];
  "update:draftDescription": [goalId: string, value: string];
  focusTitle: [goalId: string];
  focusDescription: [goalId: string];
  blurTitle: [goalId: string];
  blurDescription: [goalId: string];
  stateChange: [goalId: string, state: GoalState];
  "update:requirementPick": [goalId: string, value: string];
  addRequirement: [goalId: string];
  removeRequirement: [blocker: string, goalId: string];
  "update:parentPick": [goalId: string, value: string];
  setParent: [goalId: string];
  unsetParent: [goalId: string];
  remove: [goalId: string];
}>();
</script>

<template>
  <section
    class="do-band"
    :data-band="bandKey(bandView.band)"
  >
    <h3 class="do-band-title">{{ heading }}</h3>
    <div class="do-rows">
      <template v-for="placement in bandView.shown" :key="placement.goal">
        <FocusGoalRow
          v-if="recordOf(placement.goal)"
          :placement="placement"
          :record="recordOf(placement.goal)!"
          :draft-title="draftOf(placement.goal).title"
          :draft-description="draftOf(placement.goal).description"
          :blocked="isBlocked(placement.goal)"
          :requirement-rows="requirementRows(placement.goal)"
          :requirement-candidates="requirementCandidates(placement.goal)"
          :requirement-pick="requirementPickOf(placement.goal)"
          :parent="parentLinkOf(placement.goal)"
          :parent-summary="parentSummaryOf(placement.goal)"
          :parent-candidates="parentCandidatesOf(placement.goal)"
          :parent-pick="parentPickOf(placement.goal)"
          :marker-text="markerTextOf(placement)"
          @update:draft-title="emit('update:draftTitle', placement.goal, $event)"
          @update:draft-description="
            emit('update:draftDescription', placement.goal, $event)
          "
          @focus-title="emit('focusTitle', placement.goal)"
          @focus-description="emit('focusDescription', placement.goal)"
          @blur-title="emit('blurTitle', placement.goal)"
          @blur-description="emit('blurDescription', placement.goal)"
          @state-change="emit('stateChange', placement.goal, $event)"
          @update:requirement-pick="
            emit('update:requirementPick', placement.goal, $event)
          "
          @add-requirement="emit('addRequirement', placement.goal)"
          @remove-requirement="
            emit('removeRequirement', $event, placement.goal)
          "
          @update:parent-pick="
            emit('update:parentPick', placement.goal, $event)
          "
          @set-parent="emit('setParent', placement.goal)"
          @unset-parent="emit('unsetParent', placement.goal)"
          @remove="emit('remove', placement.goal)"
        />
      </template>
    </div>
    <button
      type="button"
      class="do-signpost"
      :hidden="bandView.signpost === null"
      @click="emit('expand', bandKey(bandView.band))"
    >
      {{ bandView.signpost?.label ?? "" }}
    </button>
  </section>
</template>
