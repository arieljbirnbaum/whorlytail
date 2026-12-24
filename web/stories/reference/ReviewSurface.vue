<script setup lang="ts">
import { computed, ref } from "vue";
import WtIcon from "../../src/design/ui/WtIcon.vue";
import WtStateGlyph from "../../src/design/ui/WtStateGlyph.vue";

import type { GoalFixture } from "./model.ts";
import {
  addLog,
  cycleGoalState,
  deleteLog,
  useReferenceStore,
} from "./store.ts";

const store = useReferenceStore();
const draft = ref("");
const wrap = ref("Design system finally feels cohesive.");

const roots = computed(() =>
  store.goals.filter(
    (goal) => goal.parentId.length === 0 && goal.id !== "g7",
  ),
);

function childrenOf(goalId: string): GoalFixture[] {
  return store.goals.filter((goal) => goal.parentId === goalId);
}

function back(): void {
  store.surface = store.reviewFrom;
}

function submit(): void {
  addLog(store, draft.value);
  draft.value = "";
}
</script>

<template>
  <section class="wt-review">
    <header class="wt-review-head">
      <button type="button" class="wt-back" @click="back">
        <WtIcon name="back" :size-px="14" />
        Back
      </button>
      <strong>Review · W52 Design Freeze</strong>
      <button
        type="button"
        class="wt-review-link"
        @click="store.modal = 'cycle'"
      >
        Edit cycle
      </button>
    </header>
    <div class="wt-review-grid">
      <div class="wt-review-goals">
        <article class="wt-review-card">
          <div v-for="goal in roots" :key="goal.id" class="wt-review-group">
            <div class="wt-review-goal">
              <WtStateGlyph
                :state="goal.state"
                @toggle="cycleGoalState(store, goal.id)"
              />
              <span>{{ goal.title }}</span>
              <button
                v-if="goal.state === 'unfinished'"
                type="button"
                class="wt-follow"
              >
                Create follow-up…
              </button>
            </div>
            <div
              v-for="child in childrenOf(goal.id)"
              :key="child.id"
              class="wt-review-goal"
              data-child="true"
            >
              <WtStateGlyph
                :state="child.state"
                @toggle="cycleGoalState(store, child.id)"
              />
              <span>{{ child.title }}</span>
              <button
                v-if="child.state === 'unfinished'"
                type="button"
                class="wt-follow"
              >
                Create follow-up…
              </button>
            </div>
            <div
              v-for="child in childrenOf(goal.id)"
              :key="`${child.id}-grand`"
            >
              <div
                v-for="grand in childrenOf(child.id)"
                :key="grand.id"
                class="wt-review-goal"
                data-child="true"
                data-grand="true"
              >
                <WtStateGlyph
                  :state="grand.state"
                  @toggle="cycleGoalState(store, grand.id)"
                />
                <span>{{ grand.title }}</span>
              </div>
            </div>
          </div>
        </article>
        <h3>Log entries</h3>
        <article v-for="entry in store.logs" :key="entry.id" class="wt-log-row">
          <header>
            <span>{{ entry.stamp }}</span>
            <span class="wt-log-actions">
              <button type="button" class="wt-review-link">Edit</button>
              <button
                type="button"
                class="wt-review-link"
                aria-label="Delete log entry"
                @click="deleteLog(store, entry.id)"
              >
                Remove
              </button>
            </span>
          </header>
          <p>{{ entry.body }}</p>
        </article>
        <form @submit.prevent="submit">
          <input
            v-model="draft"
            class="wt-log-input"
            type="text"
            placeholder="Add log entry…"
          />
        </form>
      </div>
      <label class="wt-wrap-notes">
        Cycle wrap-up notes
        <textarea v-model="wrap" class="wt-area" />
      </label>
    </div>
    <footer class="wt-review-foot">
      <span />
      <div class="wt-review-actions">
        <button type="button" class="wt-btn" data-kind="ghost" @click="back">
          Close cycle
        </button>
        <button type="button" class="wt-btn" data-kind="primary" @click="back">
          Close & plan next
        </button>
      </div>
    </footer>
  </section>
</template>
