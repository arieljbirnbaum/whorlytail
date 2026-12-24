<script setup lang="ts">
import { THEMES, type ThemeId } from "../design/tokens.ts";
import WtIcon from "../design/ui/WtIcon.vue";

defineProps<{
  open: boolean;
  who: string | null;
  theme: ThemeId;
}>();

const emit = defineEmits<{
  close: [];
  openSettings: [];
  chooseTheme: [theme: ThemeId];
  signOut: [];
}>();

function themeSwatch(theme: ThemeId): string {
  if (theme === "bamboo") return "var(--wt-plan-emerald-solid)";
  if (theme === "cobalt") return "var(--wt-plan-cobalt-solid)";
  return "var(--wt-plan-teal-solid)";
}
</script>

<template>
  <div
    v-if="open"
    id="mark-menu"
    class="wt-menu"
    role="dialog"
    aria-label="App menu"
  >
    <p v-if="who !== null" id="who" class="wt-account">{{ who }}</p>
    <button
      type="button"
      class="wt-menu-row"
      id="show-settings"
      @click="emit('openSettings')"
    >
      Settings
      <WtIcon name="settings" :size-px="14" />
    </button>
    <div class="wt-menu-row">
      Theme
      <span class="wt-theme-dots">
        <button
          v-for="entry in THEMES"
          :key="entry.id"
          type="button"
          :aria-label="entry.label"
          :aria-pressed="theme === entry.id ? 'true' : 'false'"
          :style="{ background: themeSwatch(entry.id) }"
          :data-theme-pick="entry.id"
          @click="emit('chooseTheme', entry.id)"
        />
      </span>
    </div>
    <button
      type="button"
      class="wt-menu-row wt-signout"
      id="logout"
      @click="emit('signOut')"
    >
      Sign out
    </button>
  </div>
</template>
