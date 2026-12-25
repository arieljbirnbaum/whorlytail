<script setup lang="ts">
import { computed, ref } from "vue";
import type { GoalFixture } from "../model.ts";
import WtIcon from "../ui/WtIcon.vue";
import WtModalShell from "../ui/WtModalShell.vue";
import WtStateGlyph from "../ui/WtStateGlyph.vue";

const props = defineProps<{
  goal: GoalFixture;
  parent: GoalFixture | null;
  children: ReadonlyArray<GoalFixture>;
  blockedBy: ReadonlyArray<GoalFixture>;
  blocks: ReadonlyArray<GoalFixture>;
  planTitle: string;
  previousTitle: string;
  nextTitle: string;
  cycleLabel: string;
  dueLabel: string;
}>();

const emit = defineEmits<{
  close: [];
  remove: [];
  toggleState: [goalId: string];
  updateField: [field: "title" | "description" | "outcome", value: string];
  openGoal: [goalId: string];
}>();

const parentMenu = ref(false);

function eventValue(event: Event): string {
  const target = event.target;
  if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
    return target.value;
  }
  return "";
}

const parentTitle = computed(() => props.parent?.title ?? "Backlog");
</script>

<template>
  <WtModalShell
    :title="goal.title"
    :removable="true"
    dialog-id="goal-detail"
    @close="emit('close')"
    @remove="emit('remove')"
  >
    <template #header>
      <div class="wt-crumb">
        <div class="wt-split">
          <button
            type="button"
            class="wt-crumb-parent"
            @click="parentMenu = !parentMenu"
          >
            {{ planTitle }}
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
        <button
          type="button"
          class="wt-chip"
          @click="parent !== null && emit('openGoal', parent.id)"
        >
          {{ parentTitle }}
        </button>
        <button v-if="previousTitle.length > 0" type="button" class="wt-chip">
          <WtIcon name="back" :size-px="12" />
          Prev · {{ previousTitle }}
        </button>
        <button v-if="nextTitle.length > 0" type="button" class="wt-chip">
          Next · {{ nextTitle }}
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
        @toggle="emit('toggleState', goal.id)"
      />
      <input
        class="wt-field"
        :value="goal.title"
        @change="emit('updateField', 'title', eventValue($event))"
      />
    </div>
    <label class="wt-stack">
      Description
      <textarea
        class="wt-area"
        :value="goal.description"
        @change="emit('updateField', 'description', eventValue($event))"
      />
    </label>
    <label class="wt-stack">
      Outcome
      <textarea
        class="wt-area"
        :value="goal.outcome"
        @change="emit('updateField', 'outcome', eventValue($event))"
      />
    </label>
    <section class="wt-chip-block">
      <h3>Subgoals</h3>
      <div v-for="child in children" :key="child.id" class="wt-rel-row">
        <WtStateGlyph
          :state="child.state"
          @toggle="emit('toggleState', child.id)"
        />
        <button
          type="button"
          class="wt-goal-open"
          @click="emit('openGoal', child.id)"
        >
          {{ child.title }}
        </button>
      </div>
    </section>
    <div class="wt-chip-grid">
      <section class="wt-chip-block">
        <h3>Blocked by</h3>
        <div v-for="row in blockedBy" :key="row.id" class="wt-rel-row">
          <WtStateGlyph
            :state="row.state"
            @toggle="emit('toggleState', row.id)"
          />
          <button
            type="button"
            class="wt-goal-open"
            @click="emit('openGoal', row.id)"
          >
            {{ row.title }}
          </button>
        </div>
      </section>
      <section class="wt-chip-block">
        <h3>Blocks</h3>
        <div v-for="row in blocks" :key="row.id" class="wt-rel-row">
          <WtStateGlyph
            :state="row.state"
            @toggle="emit('toggleState', row.id)"
          />
          <button
            type="button"
            class="wt-goal-open"
            @click="emit('openGoal', row.id)"
          >
            {{ row.title }}
          </button>
        </div>
      </section>
    </div>
    <div class="wt-meta-row">
      <button v-if="cycleLabel.length > 0" type="button" class="wt-chip wt-chip-cycle">
        {{ cycleLabel }}
        <WtIcon name="chevron" :size-px="12" class="wt-chevron" />
      </button>
      <button v-if="dueLabel.length > 0" type="button" class="wt-chip wt-chip-due">
        {{ dueLabel }}
        <span>Edit</span>
      </button>
    </div>
  </WtModalShell>
</template>
