<script setup lang="ts">
import { computed, nextTick, ref } from "vue";
import WtIcon from "../../src/design/ui/WtIcon.vue";
import WtSparkBeacon from "../../src/design/ui/WtSparkBeacon.vue";
import WtStateGlyph from "../../src/design/ui/WtStateGlyph.vue";
import { cycleGoalState, useReferenceStore, visibleGoals } from "./store.ts";

const store = useReferenceStore();
const goals = computed(() => visibleGoals(store));
const searchOpen = ref(store.query.length > 0);
const searchInput = ref<HTMLInputElement | null>(null);

async function openSearch(): Promise<void> {
  searchOpen.value = true;
  await nextTick();
  searchInput.value?.focus();
}

function closeSearchIfEmpty(): void {
  if (store.query.trim().length === 0) {
    searchOpen.value = false;
  }
}

function openGoal(goalId: string): void {
  store.selectedGoalId = goalId;
  store.modal = "goal";
}

function togglePlus(): void {
  store.plusOpen = !store.plusOpen;
  store.beaconPlus = false;
}
</script>

<template>
  <aside
    class="wt-tray"
    :data-open="store.trayOpen ? 'true' : 'false'"
    :data-mobile="store.layout.mobile ? 'true' : 'false'"
  >
    <header class="wt-tray-head">
      <h2>Backlog</h2>
      <button
        v-if="!searchOpen"
        type="button"
        class="wt-search-toggle"
        aria-label="Search goals"
        @click="openSearch"
      >
        <WtIcon name="search" :size-px="14" />
      </button>
      <label v-else class="wt-search">
        <WtIcon name="search" :size-px="14" />
        <span class="wt-sr">Search goals</span>
        <input
          ref="searchInput"
          v-model="store.query"
          type="search"
          placeholder="Search"
          @blur="closeSearchIfEmpty"
        />
      </label>
      <div class="wt-plus-wrap">
        <WtSparkBeacon :active="store.beaconPlus">
          <button
            type="button"
            class="wt-plus"
            aria-label="Add goal"
            @click="togglePlus"
          >
            <WtIcon name="plus" :size-px="16" />
          </button>
        </WtSparkBeacon>
        <div v-if="store.plusOpen" class="wt-popover">
          <button type="button" @click="store.plusOpen = false">
            Add next in sequence
          </button>
          <button type="button" @click="store.plusOpen = false">Add subgoal</button>
        </div>
      </div>
    </header>
    <div class="wt-tray-body">
      <p v-if="goals.length === 0" class="wt-empty">
        <strong>No goals yet</strong>
        Goals here can be dragged onto any cycle.
      </p>
      <article
        v-for="goal in goals"
        :key="goal.id"
        class="wt-goal"
        :data-queued="goal.queued ? 'true' : 'false'"
      >
        <div class="wt-goal-row">
          <WtStateGlyph
            :state="goal.state"
            @toggle="cycleGoalState(store, goal.id)"
          />
          <button type="button" class="wt-goal-open" @click="openGoal(goal.id)">
            {{ goal.title }}
          </button>
        </div>
        <p v-if="goal.sequence.length > 0" class="wt-goal-meta">{{ goal.sequence }}</p>
        <span v-if="goal.queued" class="wt-tag">Queued locally</span>
      </article>
      <svg
        v-if="goals.length > 1"
        class="wt-blocks"
        viewBox="0 0 40 240"
        aria-hidden="true"
      >
        <path
          d="M8 16 C 34 64, 34 168, 8 216"
          fill="none"
          stroke="currentColor"
          stroke-dasharray="3 5"
          stroke-width="1.6"
        />
      </svg>
    </div>
  </aside>
</template>
