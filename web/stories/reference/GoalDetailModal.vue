<script setup lang="ts">
import { computed, ref } from "vue";
import WtIcon from "../../src/design/ui/WtIcon.vue";
import WtModalShell from "../../src/design/ui/WtModalShell.vue";
import WtStateGlyph from "../../src/design/ui/WtStateGlyph.vue";
import {
  cycleGoalState,
  deleteGoal,
  selectedGoal,
  setGoalField,
  useReferenceStore,
} from "./store.ts";

const store = useReferenceStore();
const parentMenu = ref(false);

function eventValue(event: Event): string {
  const target = event.target;
  if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
    return target.value;
  }
  return "";
}
const goal = computed(() => selectedGoal(store));
const parent = computed(() => {
  const current = goal.value;
  if (current === null || current.parentId.length === 0) return null;
  const match = store.goals.find((entry) => entry.id === current.parentId);
  if (match === undefined) return null;
  return match;
});
const children = computed(() => {
  const current = goal.value;
  if (current === null) return [];
  return store.goals.filter((entry) => entry.parentId === current.id);
});
const blockedGoal = computed(() => {
  const match = store.goals.find((entry) => entry.id === "g7");
  if (match === undefined) return null;
  return match;
});

function openParent(): void {
  const current = parent.value;
  if (current === null) return;
  store.selectedGoalId = current.id;
}
</script>

<template>
  <WtModalShell
    v-if="goal !== null"
    :title="goal.title"
    :removable="true"
    dialog-id="story-goal-detail"
    @close="store.modal = 'none'"
    @remove="deleteGoal(store, goal.id)"
  >
    <template #header>
      <div class="wt-crumb">
        <div class="wt-split">
          <button
            type="button"
            class="wt-crumb-parent"
            @click="parentMenu = !parentMenu"
          >
            My Plan
          </button>
          <button
            type="button"
            class="wt-crumb-chevron"
            aria-label="Reparent"
            @click="parentMenu = !parentMenu"
          >
            <WtIcon name="chevron" :size-px="12" class="wt-chevron" />
          </button>
        </div>
        <button type="button" class="wt-chip" @click="openParent">
          {{ parent?.title ?? "Backlog" }}
        </button>
        <button type="button" class="wt-chip">
          <WtIcon name="back" :size-px="12" />
          Prev · Implement Review UX
        </button>
        <button type="button" class="wt-chip">
          Next · Fix calendar jank
          <WtIcon name="chevron" :size-px="12" class="wt-chevron-right" />
        </button>
        <div v-if="parentMenu" class="wt-popover">
          <button type="button" @click="parentMenu = false">Move to parent…</button>
          <button type="button" @click="parentMenu = false">Unlink</button>
        </div>
      </div>
    </template>
    <div class="wt-goal-title-row">
      <WtStateGlyph
        :state="goal.state"
        @toggle="cycleGoalState(store, goal.id)"
      />
      <input
        class="wt-field"
        :value="goal.title"
        @change="setGoalField(store, goal.id, 'title', eventValue($event))"
      />
    </div>
    <label class="wt-stack">
      Description
      <textarea
        class="wt-area"
        :value="goal.description"
        @change="setGoalField(store, goal.id, 'description', eventValue($event))"
      />
    </label>
    <label class="wt-stack">
      Outcome
      <textarea
        class="wt-area"
        :value="goal.outcome"
        @change="setGoalField(store, goal.id, 'outcome', eventValue($event))"
      />
    </label>
    <section class="wt-chip-block">
      <h3>Subgoals</h3>
      <div v-for="child in children" :key="child.id" class="wt-rel-row">
        <WtStateGlyph
          :state="child.state"
          @toggle="cycleGoalState(store, child.id)"
        />
        <button
          type="button"
          class="wt-goal-open"
          @click="store.selectedGoalId = child.id"
        >
          {{ child.title }}
        </button>
      </div>
    </section>
    <div class="wt-chip-grid">
      <section class="wt-chip-block">
        <h3>Blocked by</h3>
        <div class="wt-rel-row">
          <WtStateGlyph state="done" @toggle="cycleGoalState(store, 'g5')" />
          <button
            type="button"
            class="wt-goal-open"
            @click="store.selectedGoalId = 'g5'"
          >
            Brand pack & tokens
          </button>
        </div>
      </section>
      <section class="wt-chip-block">
        <h3>Blocks</h3>
        <div v-if="blockedGoal !== null" class="wt-rel-row">
          <WtStateGlyph
            :state="blockedGoal.state"
            @toggle="cycleGoalState(store, blockedGoal.id)"
          />
          <button
            type="button"
            class="wt-goal-open"
            @click="store.selectedGoalId = blockedGoal.id"
          >
            {{ blockedGoal.title }}
          </button>
        </div>
      </section>
    </div>
    <div class="wt-meta-row">
      <button type="button" class="wt-chip wt-chip-cycle">
        Cycle · W52 · Design Freeze
        <WtIcon name="chevron" :size-px="12" class="wt-chevron" />
      </button>
      <button type="button" class="wt-chip wt-chip-due">
        Due · Sun Oct 25 · 02:30
        <span>Edit</span>
      </button>
    </div>
  </WtModalShell>
</template>
