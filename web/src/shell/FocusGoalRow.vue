<script setup lang="ts">
import { computed } from "vue";
import { bandKey, type DoPlacement } from "../domain/do.ts";
import {
  type FocusMarker,
  type FocusNeighbor,
  markerLabel,
  neighborKindLabel,
} from "../domain/focus.ts";
import {
  type GoalRecord,
  type GoalState,
  goalStates,
  isGoalState,
} from "../domain/goals.ts";

const props = defineProps<{
  placement: DoPlacement;
  record: GoalRecord;
  selected: boolean;
  blocked: boolean;
  markers: readonly FocusMarker[];
  neighbors: readonly FocusNeighbor[];
  prominentPunt: boolean;
  menuOpen: boolean;
}>();

const emit = defineEmits<{
  select: [];
  openDepth: [];
  "update:state": [state: GoalState];
  punt: [];
  "update:menuOpen": [open: boolean];
  followNeighbor: [goal: string];
}>();

const stateLabels: ReadonlyMap<GoalState, string> = new Map([
  ["needsAction", "Needs action"],
  ["inProgress", "In progress"],
  ["completed", "Completed"],
  ["cancelled", "Cancelled"],
]);

const visibleNeighbors = computed(() => props.neighbors.slice(0, 4));
const overflowNeighbors = computed(() =>
  Math.max(0, props.neighbors.length - visibleNeighbors.value.length),
);

function onStateChange(event: Event): void {
  const select = event.target;
  if (!(select instanceof HTMLSelectElement)) return;
  const value = select.value;
  if (!isGoalState(value)) return;
  emit("update:state", value);
}

function toggleMenu(event: Event): void {
  event.stopPropagation();
  emit("update:menuOpen", !props.menuOpen);
}

function onPunt(event: Event): void {
  event.stopPropagation();
  emit("update:menuOpen", false);
  emit("punt");
}

function onOpenDepth(event: Event): void {
  event.stopPropagation();
  emit("update:menuOpen", false);
  emit("openDepth");
}
</script>

<template>
  <article
    class="focus-row"
    :class="{ 'focus-row-selected': selected }"
    :data-goal="placement.goal"
    :data-band="bandKey(placement.band)"
    :data-prominence="placement.prominence"
    :data-row-kind="placement.rowKind"
    :data-overdue="placement.overdue ? 'true' : undefined"
    :data-current-cycle="placement.inCurrentCycle ? 'true' : undefined"
    :data-blocked="blocked ? 'true' : undefined"
    :data-selected="selected ? 'true' : undefined"
    @click="emit('select')"
  >
    <div class="focus-row-main">
      <label class="focus-row-state">
        <span class="visually-hidden">State</span>
        <select
          class="goal-state"
          :value="record.state"
          @click.stop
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
      <button
        type="button"
        class="focus-row-title"
        :aria-pressed="selected ? 'true' : 'false'"
        @click.stop="emit('openDepth')"
      >
        {{ record.title.length === 0 ? "Untitled goal" : record.title }}
      </button>
      <button
        v-if="prominentPunt"
        type="button"
        class="focus-punt-prominent"
        @click="onPunt"
      >
        Punt
      </button>
      <div class="focus-row-menu">
        <button
          type="button"
          class="focus-row-more ghost"
          :aria-expanded="menuOpen ? 'true' : 'false'"
          aria-label="More actions"
          @click="toggleMenu"
        >
          ⋯
        </button>
        <div v-if="menuOpen" class="focus-row-menu-panel" role="menu">
          <button type="button" role="menuitem" @click="onOpenDepth">
            Open depth
          </button>
          <button
            v-if="!prominentPunt"
            type="button"
            role="menuitem"
            @click="onPunt"
          >
            Punt
          </button>
        </div>
      </div>
    </div>
    <ul
      v-if="markers.length > 0"
      class="focus-row-markers"
      aria-label="Markers"
    >
      <li
        v-for="marker in markers"
        :key="marker"
        class="focus-marker"
        :data-marker="marker"
      >
        {{ markerLabel(marker) }}
      </li>
    </ul>
    <ul
      v-if="selected && neighbors.length > 0"
      class="focus-row-neighbors"
      aria-label="Neighbors"
    >
      <li v-for="neighbor in visibleNeighbors" :key="neighbor.goal">
        <button
          type="button"
          class="focus-neighbor-chip"
          :data-neighbor-kind="neighbor.kind"
          @click.stop="emit('followNeighbor', neighbor.goal)"
        >
          <span class="focus-neighbor-kind">{{
            neighborKindLabel(neighbor.kind)
          }}</span>
          {{ neighbor.title }}
        </button>
      </li>
      <li v-if="overflowNeighbors > 0" class="focus-neighbor-overflow">
        +{{ overflowNeighbors }}
      </li>
    </ul>
  </article>
</template>
