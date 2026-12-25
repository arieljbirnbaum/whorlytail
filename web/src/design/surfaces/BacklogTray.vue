<script setup lang="ts">
import { computed, nextTick, ref } from "vue";
import type { GoalFixture } from "../model.ts";
import WtIcon from "../ui/WtIcon.vue";
import WtSparkBeacon from "../ui/WtSparkBeacon.vue";
import WtStateGlyph from "../ui/WtStateGlyph.vue";

const props = defineProps<{
  goals: ReadonlyArray<GoalFixture>;
  query: string;
  trayOpen: boolean;
  mobile: boolean;
  plusOpen: boolean;
  beaconPlus: boolean;
}>();

const emit = defineEmits<{
  "update:query": [query: string];
  togglePlus: [];
  toggleState: [goalId: string];
  openGoal: [goalId: string];
}>();

const searchOpen = ref(props.query.length > 0);
const searchInput = ref<HTMLInputElement | null>(null);

const visible = computed(() => {
  const needle = props.query.trim().toLowerCase();
  if (needle.length === 0) return props.goals;
  return props.goals.filter((goal) =>
    goal.title.toLowerCase().includes(needle),
  );
});

async function openSearch(): Promise<void> {
  searchOpen.value = true;
  await nextTick();
  searchInput.value?.focus();
}

function closeSearchIfEmpty(): void {
  if (props.query.trim().length === 0) {
    searchOpen.value = false;
  }
}

function onQuery(event: Event): void {
  const target = event.target;
  if (!(target instanceof HTMLInputElement)) return;
  emit("update:query", target.value);
}
</script>

<template>
  <aside
    class="wt-tray"
    :data-open="trayOpen ? 'true' : 'false'"
    :data-mobile="mobile ? 'true' : 'false'"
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
          :value="query"
          type="search"
          placeholder="Search"
          @input="onQuery"
          @blur="closeSearchIfEmpty"
        />
      </label>
      <div class="wt-plus-wrap">
        <WtSparkBeacon :active="beaconPlus">
          <button
            type="button"
            class="wt-plus"
            aria-label="Add goal"
            @click="emit('togglePlus')"
          >
            <WtIcon name="plus" :size-px="16" />
          </button>
        </WtSparkBeacon>
        <div v-if="plusOpen" class="wt-popover">
          <button type="button" @click="emit('togglePlus')">
            Add next in sequence
          </button>
          <button type="button" @click="emit('togglePlus')">Add subgoal</button>
        </div>
      </div>
    </header>
    <div class="wt-tray-body">
      <p v-if="visible.length === 0" class="wt-empty">
        <strong>No goals yet</strong>
        Goals here can be dragged onto any cycle.
      </p>
      <article
        v-for="goal in visible"
        :key="goal.id"
        class="wt-goal"
        :data-queued="goal.queued ? 'true' : 'false'"
      >
        <div class="wt-goal-row">
          <WtStateGlyph
            :state="goal.state"
            @toggle="emit('toggleState', goal.id)"
          />
          <button
            type="button"
            class="wt-goal-open"
            @click="emit('openGoal', goal.id)"
          >
            {{ goal.title }}
          </button>
        </div>
        <p v-if="goal.sequence.length > 0" class="wt-goal-meta">{{ goal.sequence }}</p>
        <span v-if="goal.queued" class="wt-tag">Queued locally</span>
      </article>
      <svg
        v-if="visible.length > 1"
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
