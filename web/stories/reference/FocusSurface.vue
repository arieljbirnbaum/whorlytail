<script setup lang="ts">
import { computed } from "vue";
import WtStateGlyph from "../../src/design/ui/WtStateGlyph.vue";
import { cycleGoalState, useReferenceStore } from "./store.ts";

const store = useReferenceStore();

const finished = computed(() =>
  store.goals.filter((goal) => goal.state === "done"),
);
const unfinished = computed(() =>
  store.goals.filter((goal) => goal.state === "unfinished"),
);
const nowGoals = computed(() =>
  store.goals.filter((goal) => goal.state === "active"),
);
const nextGoals = computed(() =>
  store.goals.filter((goal) => goal.state === "todo" && goal.id !== "g7"),
);
const laterGoals = computed(() =>
  store.goals.filter((goal) => goal.id === "g7"),
);

const empty = computed(
  () =>
    finished.value.length === 0 &&
    unfinished.value.length === 0 &&
    nowGoals.value.length === 0 &&
    nextGoals.value.length === 0 &&
    laterGoals.value.length === 0,
);

function openReview(): void {
  store.reviewFrom = "focus";
  store.surface = "review";
}
</script>

<template>
  <section class="wt-focus">
    <div v-if="empty" class="wt-empty-focus">
      <strong>Nothing scheduled right now</strong>
      <p>Your active cycles are clear.</p>
    </div>
    <template v-else>
      <section v-if="finished.length > 0" class="wt-band" data-band="finished">
        <header class="wt-band-label">Finished</header>
        <div v-for="goal in finished" :key="goal.id" class="wt-focus-row">
          <WtStateGlyph :state="goal.state" @toggle="cycleGoalState(store, goal.id)" />
          <span>{{ goal.title }}</span>
        </div>
      </section>
      <section
        v-if="unfinished.length > 0"
        class="wt-band"
        data-band="unfinished"
      >
        <header class="wt-band-label">
          Unfinished
          <button type="button" class="wt-review-link" @click="openReview">
            Review cycle
          </button>
        </header>
        <div v-for="goal in unfinished" :key="goal.id" class="wt-focus-row">
          <WtStateGlyph :state="goal.state" @toggle="cycleGoalState(store, goal.id)" />
          <span>{{ goal.title }}</span>
        </div>
      </section>
      <section class="wt-band" data-band="now">
        <header class="wt-band-label">Now</header>
        <div v-for="goal in nowGoals" :key="goal.id" class="wt-focus-row">
          <WtStateGlyph :state="goal.state" @toggle="cycleGoalState(store, goal.id)" />
          <span>{{ goal.title }}</span>
        </div>
      </section>
      <section class="wt-band" data-band="next">
        <header class="wt-band-label">Next</header>
        <div v-for="goal in nextGoals" :key="goal.id" class="wt-focus-row">
          <WtStateGlyph :state="goal.state" @toggle="cycleGoalState(store, goal.id)" />
          <span>{{ goal.title }}</span>
        </div>
      </section>
      <section
        v-if="laterGoals.length > 0"
        class="wt-band"
        data-band="later"
      >
        <header class="wt-band-label">Later</header>
        <div v-for="goal in laterGoals" :key="goal.id" class="wt-focus-row">
          <WtStateGlyph :state="goal.state" @toggle="cycleGoalState(store, goal.id)" />
          <span>{{ goal.title }}</span>
        </div>
      </section>
    </template>
  </section>
</template>
