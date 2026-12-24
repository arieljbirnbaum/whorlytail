<script setup lang="ts">
import { computed } from "vue";
import WtStateGlyph from "../design/ui/WtStateGlyph.vue";
import type { DoPlacement } from "../domain/do.ts";
import {
  type FocusLaneId,
  type FocusMarker,
  type FocusNeighbor,
  markerLabel,
  neighborKindLabel,
} from "../domain/focus.ts";
import type { GoalRecord, GoalState } from "../domain/goals.ts";
import type { DueRow } from "../domain/schedule.ts";
import { goalGlyphState, nextGlyphDomainState } from "../ui/glyph.ts";
import { goalTitleIsUntitled, goalTitleLabel } from "../ui/labels.ts";

const props = defineProps<{
  placement: DoPlacement;
  record: GoalRecord;
  selected: boolean;
  blocked: boolean;
  markers: readonly FocusMarker[];
  neighbors: readonly FocusNeighbor[];
  dueTether: string | null;
  lane: FocusLaneId;
  dues: readonly DueRow[];
  nowMs: number;
}>();

const emit = defineEmits<{
  select: [];
  openDepth: [];
  "update:state": [state: GoalState];
  followNeighbor: [goal: string];
}>();

const visibleMarkers = computed(() =>
  props.dueTether === null
    ? props.markers
    : props.markers.filter((marker) => marker !== "overdue"),
);
const visibleNeighbors = computed(() => props.neighbors.slice(0, 4));
const overflowNeighbors = computed(() =>
  Math.max(0, props.neighbors.length - visibleNeighbors.value.length),
);
const glyphState = computed(() =>
  goalGlyphState({
    record: props.record,
    dues: props.dues,
    nowMs: props.nowMs,
  }),
);

function toggleState(): void {
  emit("update:state", nextGlyphDomainState(props.record.state));
}
</script>

<template>
  <!-- biome-ignore lint/a11y/useKeyWithClickEvents: row hosts nested controls; selection is mouse-driven -->
  <article
    class="focus-row wt-focus-row"
    :class="{ 'focus-row-selected': selected }"
    :data-goal="placement.goal"
    :data-band="lane"
    :data-prominence="placement.prominence"
    :data-row-kind="placement.rowKind"
    :data-overdue="placement.overdue ? 'true' : undefined"
    :data-current-cycle="placement.inCurrentCycle ? 'true' : undefined"
    :data-blocked="blocked ? 'true' : undefined"
    :data-selected="selected ? 'true' : undefined"
    @click="emit('select')"
  >
    <div class="focus-row-main">
      <WtStateGlyph :state="glyphState" @toggle="toggleState" />
      <button
        type="button"
        class="focus-row-title"
        :class="{ 'goal-title-untitled': goalTitleIsUntitled(record.title) }"
        :aria-pressed="selected ? 'true' : 'false'"
        @click.stop="emit('openDepth')"
      >
        {{ goalTitleLabel(record.title) }}
      </button>
    </div>
    <p v-if="dueTether !== null" class="focus-due-tether">
      <span class="focus-due-tether-label">{{ dueTether }}</span>
      <span class="focus-due-tether-line" aria-hidden="true"></span>
      <span class="focus-due-tether-flag">Overdue</span>
    </p>
    <ul
      v-if="visibleMarkers.length > 0"
      class="focus-row-markers"
      aria-label="Markers"
    >
      <li
        v-for="marker in visibleMarkers"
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
          <span
            :class="{
              'goal-title-untitled': goalTitleIsUntitled(neighbor.title),
            }"
            >{{ goalTitleLabel(neighbor.title) }}</span
          >
        </button>
      </li>
      <li v-if="overflowNeighbors > 0" class="focus-neighbor-overflow">
        +{{ overflowNeighbors }}
      </li>
    </ul>
  </article>
</template>
