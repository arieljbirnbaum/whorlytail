<script setup lang="ts">
import { THEMES, type ThemeId } from "../tokens.ts";
import WtIcon from "../ui/WtIcon.vue";
import WtModalShell from "../ui/WtModalShell.vue";

defineProps<{
  who: string;
  timeZone: string;
  weekStartsOn: string;
  theme: ThemeId;
}>();

const emit = defineEmits<{
  close: [];
  chooseTheme: [theme: ThemeId];
  signOut: [];
}>();
</script>

<template>
  <WtModalShell
    title="Settings"
    :removable="false"
    dialog-id="design-settings"
    @close="emit('close')"
    @remove="emit('close')"
  >
    <div class="wt-stack">
      Account
      <span class="wt-account-row">{{ who }}</span>
    </div>
    <div class="wt-theme-grid">
      <button
        v-for="entry in THEMES"
        :key="entry.id"
        type="button"
        class="wt-theme-card"
        :data-theme="entry.id"
        :aria-pressed="theme === entry.id"
        @click="emit('chooseTheme', entry.id)"
      >
        <strong>{{ entry.label }}</strong>
      </button>
    </div>
    <label class="wt-stack">
      Time zone
      <button type="button" class="wt-field wt-select">
        {{ timeZone }}
        <WtIcon name="chevron" :size-px="12" class="wt-chevron" />
      </button>
    </label>
    <label class="wt-stack">
      Week starts on
      <button type="button" class="wt-field wt-select">
        {{ weekStartsOn }}
        <WtIcon name="chevron" :size-px="12" class="wt-chevron" />
      </button>
    </label>
    <button type="button" class="wt-menu-row wt-signout" @click="emit('signOut')">
      Sign out
    </button>
  </WtModalShell>
</template>
