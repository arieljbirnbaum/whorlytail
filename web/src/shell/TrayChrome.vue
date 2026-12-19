<script setup lang="ts">
import { useTemplateRef } from "vue";
import { consumeEscape } from "../ui/overlay-a11y.ts";

defineProps<{
  dock: "top" | "bottom";
  searchQuery: string;
  matchCount: number;
  matchIndex: number;
  searchOpen: boolean;
}>();

const emit = defineEmits<{
  "add-goal": [];
  "toggle-search": [];
  "close-search": [];
  "update:searchQuery": [value: string];
  "search-prev": [];
  "search-next": [];
}>();

const searchInput = useTemplateRef<HTMLInputElement>("searchInput");

function onSearchInput(event: Event): void {
  const target = event.target;
  if (!(target instanceof HTMLInputElement)) return;
  emit("update:searchQuery", target.value);
}

function onSearchKey(event: KeyboardEvent): void {
  if (!consumeEscape(event)) return;
  emit("close-search");
}

function focusSearch(): void {
  const input = searchInput.value;
  if (input === null) return;
  input.focus();
}

defineExpose({
  focusSearch,
});
</script>

<template>
  <section
    class="tray-floating"
    id="tray-chrome"
    :data-tray-dock="dock"
    aria-label="Tray chrome"
  >
    <div class="tray-floating-actions">
      <button
        type="button"
        id="add-goal-fab"
        class="tray-fab"
        aria-label="Add goal"
        title="Add goal"
        @click="emit('add-goal')"
      >
        +
      </button>
      <button
        type="button"
        id="tray-search-toggle"
        class="tray-search-toggle ghost"
        :aria-pressed="searchOpen ? 'true' : 'false'"
        aria-label="Search goals"
        @click="emit('toggle-search')"
      >
        Search
      </button>
    </div>

    <search
      v-if="searchOpen"
      class="tray-search"
      id="tray-search"
    >
      <label
        >Find
        <input
          id="tray-search-input"
          ref="searchInput"
          type="search"
          aria-label="Find goals"
          :value="searchQuery"
          @input="onSearchInput"
          @keydown="onSearchKey"
      /></label>
      <p class="tray-search-count" aria-live="polite">
        <template v-if="searchQuery.trim().length === 0">Type to highlight</template>
        <template v-else-if="matchCount === 0">No matches</template>
        <template v-else>{{ matchIndex + 1 }} / {{ matchCount }}</template>
      </p>
      <button
        type="button"
        id="tray-search-prev"
        class="ghost"
        :disabled="matchCount === 0"
        @click="emit('search-prev')"
      >
        Prev
      </button>
      <button
        type="button"
        id="tray-search-next"
        class="ghost"
        :disabled="matchCount === 0"
        @click="emit('search-next')"
      >
        Next
      </button>
    </search>
  </section>
</template>
