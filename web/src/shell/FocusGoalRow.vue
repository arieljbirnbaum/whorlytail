<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from "vue";
import type { DoPlacement } from "../domain/do.ts";
import {
  type FocusLaneId,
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
import {
  goalStateLabel,
  goalTitleIsUntitled,
  goalTitleLabel,
} from "../ui/labels.ts";

const props = defineProps<{
  placement: DoPlacement;
  record: GoalRecord;
  selected: boolean;
  blocked: boolean;
  markers: readonly FocusMarker[];
  neighbors: readonly FocusNeighbor[];
  prominentPunt: boolean;
  dueTether: string | null;
  menuOpen: boolean;
  lane: FocusLaneId;
}>();

const emit = defineEmits<{
  select: [];
  openDepth: [];
  "update:state": [state: GoalState];
  punt: [];
  "update:menuOpen": [open: boolean];
  followNeighbor: [goal: string];
}>();

const moreButton = ref<HTMLButtonElement | null>(null);
const menuPanel = ref<HTMLElement | null>(null);
const menuStyle = ref({ top: "0px", left: "0px" });

const visibleMarkers = computed(() =>
  props.dueTether === null
    ? props.markers
    : props.markers.filter((marker) => marker !== "overdue"),
);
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
  const next = !props.menuOpen;
  if (next) placeMenu(event.currentTarget);
  emit("update:menuOpen", next);
}

function placeMenu(target: EventTarget | null): void {
  if (!(target instanceof HTMLElement)) return;
  const rect = target.getBoundingClientRect();
  const width = 188;
  const left = Math.max(
    8,
    Math.min(rect.right - width, window.innerWidth - width - 8),
  );
  const top = Math.min(rect.bottom + 6, window.innerHeight - 96);
  menuStyle.value = {
    top: `${String(Math.round(top))}px`,
    left: `${String(Math.round(left))}px`,
  };
}

function onMenuKey(event: KeyboardEvent): void {
  if (event.key !== "Escape") return;
  emit("update:menuOpen", false);
}

function onMenuPointer(event: PointerEvent): void {
  const target = event.target;
  if (!(target instanceof Node)) return;
  const panel = menuPanel.value;
  const button = moreButton.value;
  if (panel?.contains(target)) return;
  if (button?.contains(target)) return;
  emit("update:menuOpen", false);
}

watch(
  () => props.menuOpen,
  (open) => {
    if (open) {
      window.addEventListener("keydown", onMenuKey);
      window.addEventListener("pointerdown", onMenuPointer);
      return;
    }
    window.removeEventListener("keydown", onMenuKey);
    window.removeEventListener("pointerdown", onMenuPointer);
  },
);

onBeforeUnmount(() => {
  window.removeEventListener("keydown", onMenuKey);
  window.removeEventListener("pointerdown", onMenuPointer);
});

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
  <!-- biome-ignore lint/a11y/useKeyWithClickEvents: row hosts nested controls; selection is mouse-driven -->
  <article
    class="focus-row"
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
      <label class="focus-row-state">
        <span class="visually-hidden">State</span>
        <select
          class="goal-state"
          :data-state="record.state"
          :value="record.state"
          @click.stop
          @change="onStateChange"
        >
          <option
            v-for="state in goalStates"
            :key="state"
            :value="state"
          >
            {{ goalStateLabel(state) }}
          </option>
        </select>
      </label>
      <button
        type="button"
        class="focus-row-title"
        :class="{ 'goal-title-untitled': goalTitleIsUntitled(record.title) }"
        :aria-pressed="selected ? 'true' : 'false'"
        @click.stop="emit('openDepth')"
      >
        {{ goalTitleLabel(record.title) }}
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
          ref="moreButton"
          type="button"
          class="focus-row-more ghost"
          :aria-expanded="menuOpen ? 'true' : 'false'"
          aria-haspopup="menu"
          aria-label="More actions"
          @click="toggleMenu"
        >
          ⋯
        </button>
        <Teleport to="body">
          <div
            v-if="menuOpen"
            ref="menuPanel"
            class="focus-menu-popover"
            role="menu"
            :style="menuStyle"
          >
            <button type="button" role="menuitem" @click="onOpenDepth">
              Open details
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
        </Teleport>
      </div>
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
