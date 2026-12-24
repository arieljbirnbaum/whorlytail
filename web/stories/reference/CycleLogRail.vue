<script setup lang="ts">
import { ref } from "vue";
import WtIcon from "../../src/design/ui/WtIcon.vue";
import { addLog, useReferenceStore } from "./store.ts";

const store = useReferenceStore();
const draft = ref("");

function submit(): void {
  addLog(store, draft.value);
  draft.value = "";
}
</script>

<template>
  <aside
    class="wt-log"
    :data-open="store.logOpen || store.rightDrawer ? 'true' : 'false'"
    :data-mobile="store.layout.mobile ? 'true' : 'false'"
  >
    <header class="wt-log-head">
      <strong>Cycle Log</strong>
      <button
        type="button"
        class="wt-icon-btn"
        aria-label="Collapse Cycle Log"
        @click="store.logOpen = false; store.rightDrawer = false"
      >
        <WtIcon name="chevron" :size-px="12" class="wt-chevron" />
      </button>
    </header>
    <p v-if="store.logs.length === 0" class="wt-empty-rail">No notes yet</p>
    <article v-for="entry in store.logs" :key="entry.id" class="wt-log-entry">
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
