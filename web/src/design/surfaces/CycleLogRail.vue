<script setup lang="ts">
import { ref } from "vue";
import type { LogEntry } from "../model.ts";
import WtIcon from "../ui/WtIcon.vue";

defineProps<{
  logs: ReadonlyArray<LogEntry>;
  open: boolean;
  mobile: boolean;
}>();

const emit = defineEmits<{
  close: [];
  addLog: [body: string];
}>();

const draft = ref("");

function submit(): void {
  emit("addLog", draft.value);
  draft.value = "";
}
</script>

<template>
  <aside
    class="wt-log"
    :data-open="open ? 'true' : 'false'"
    :data-mobile="mobile ? 'true' : 'false'"
  >
    <header class="wt-log-head">
      <strong>Cycle Log</strong>
      <button
        type="button"
        class="wt-icon-btn"
        aria-label="Collapse Cycle Log"
        @click="emit('close')"
      >
        <WtIcon name="chevron" :size-px="12" class="wt-chevron" />
      </button>
    </header>
    <p v-if="logs.length === 0" class="wt-empty-rail">No notes yet</p>
    <article v-for="entry in logs" :key="entry.id" class="wt-log-entry">
      <header>
        <span>{{ entry.stamp }}</span>
        <button type="button" class="wt-review-link">Edit</button>
      </header>
      <p>{{ entry.body }}</p>
    </article>
    <form class="wt-log-form" @submit.prevent="submit">
      <input
        v-model="draft"
        class="wt-log-input"
        type="text"
        placeholder="Jot a quick note…"
      />
    </form>
  </aside>
</template>
