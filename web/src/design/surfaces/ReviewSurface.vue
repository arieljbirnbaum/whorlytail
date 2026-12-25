<script setup lang="ts">
import { computed, ref } from "vue";
import type { GoalFixture, LogEntry } from "../model.ts";
import WtIcon from "../ui/WtIcon.vue";
import WtStateGlyph from "../ui/WtStateGlyph.vue";

const props = defineProps<{
  heading: string;
  goals: ReadonlyArray<GoalFixture>;
  logs: ReadonlyArray<LogEntry>;
  wrapNotes: string;
}>();

const emit = defineEmits<{
  back: [];
  editCycle: [];
  toggleState: [goalId: string];
  addLog: [body: string];
  deleteLog: [logId: string];
  "update:wrapNotes": [notes: string];
}>();

const draft = ref("");

const roots = computed(() =>
  props.goals.filter((goal) => goal.parentId.length === 0),
);

function childrenOf(goalId: string): GoalFixture[] {
  return props.goals.filter((goal) => goal.parentId === goalId);
}

function submit(): void {
  emit("addLog", draft.value);
  draft.value = "";
}

function onWrap(event: Event): void {
  const target = event.target;
  if (!(target instanceof HTMLTextAreaElement)) return;
  emit("update:wrapNotes", target.value);
}
</script>

<template>
  <section class="wt-review">
    <header class="wt-review-head">
      <button type="button" class="wt-back" @click="emit('back')">
        <WtIcon name="back" :size-px="14" />
        Back
      </button>
      <strong>{{ heading }}</strong>
      <button
        type="button"
        class="wt-review-link"
        @click="emit('editCycle')"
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
                @toggle="emit('toggleState', goal.id)"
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
                @toggle="emit('toggleState', child.id)"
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
                  @toggle="emit('toggleState', grand.id)"
                />
                <span>{{ grand.title }}</span>
              </div>
            </div>
          </div>
        </article>
        <h3>Log entries</h3>
        <article v-for="entry in logs" :key="entry.id" class="wt-log-row">
          <header>
            <span>{{ entry.stamp }}</span>
            <span class="wt-log-actions">
              <button type="button" class="wt-review-link">Edit</button>
              <button
                type="button"
                class="wt-review-link"
                aria-label="Delete log entry"
                @click="emit('deleteLog', entry.id)"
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
        <textarea :value="wrapNotes" class="wt-area" @input="onWrap" />
      </label>
    </div>
    <footer class="wt-review-foot">
      <span />
      <div class="wt-review-actions">
        <button type="button" class="wt-btn" data-kind="ghost" @click="emit('back')">
          Close cycle
        </button>
        <button type="button" class="wt-btn" data-kind="primary" @click="emit('back')">
          Close & plan next
        </button>
      </div>
    </footer>
  </section>
</template>
