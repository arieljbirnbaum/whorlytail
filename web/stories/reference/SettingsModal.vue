<script setup lang="ts">
import { onMounted, onUnmounted, ref } from "vue";
import { THEMES, type ThemeId } from "../../src/design/tokens.ts";
import WtIcon from "../../src/design/ui/WtIcon.vue";
import WtModalShell from "../../src/design/ui/WtModalShell.vue";
import { applyStoreTheme, readDocumentTheme, useReferenceStore } from "./store.ts";

const store = useReferenceStore();
const theme = ref<ThemeId>(readDocumentTheme());
let observer: MutationObserver | null = null;

function choose(next: ThemeId): void {
  applyStoreTheme(next);
  theme.value = next;
}

onMounted(() => {
  observer = new MutationObserver(() => {
    theme.value = readDocumentTheme();
  });
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-theme"],
  });
});

onUnmounted(() => {
  if (observer !== null) observer.disconnect();
});
</script>

<template>
  <WtModalShell
    title="Settings"
    :removable="false"
    dialog-id="story-settings"
    @close="store.modal = 'none'"
    @remove="store.modal = 'none'"
  >
    <div class="wt-stack">
      Account
      <span class="wt-account-row">ariel.j.birnbaum</span>
    </div>
    <div class="wt-theme-grid">
      <button
        v-for="entry in THEMES"
        :key="entry.id"
        type="button"
        class="wt-theme-card"
        :data-theme="entry.id"
        :aria-pressed="theme === entry.id"
        @click="choose(entry.id)"
      >
        <strong>{{ entry.label }}</strong>
      </button>
    </div>
    <label class="wt-stack">
      Time zone
      <button type="button" class="wt-field wt-select">
        Europe/Berlin
        <WtIcon name="chevron" :size-px="12" class="wt-chevron" />
      </button>
    </label>
    <label class="wt-stack">
      Week starts on
      <button type="button" class="wt-field wt-select">
        Monday
        <WtIcon name="chevron" :size-px="12" class="wt-chevron" />
      </button>
    </label>
    <button type="button" class="wt-menu-row wt-signout">Sign out</button>
  </WtModalShell>
</template>
