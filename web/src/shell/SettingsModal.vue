<script setup lang="ts">
import { THEMES, type ThemeId } from "../design/tokens.ts";
import WtModalShell from "../design/ui/WtModalShell.vue";
import type { DoExperiments } from "../domain/do.ts";
import type { WeekStart } from "../persist/week-start.ts";
import DoExperimentsPanel from "./DoExperimentsPanel.vue";

defineProps<{
  theme: ThemeId;
  who: string | null;
  verifiedEmail: string | null;
  timeZone: string | null;
  weekStart: WeekStart;
  experiments: DoExperiments;
  showExperiments: boolean;
}>();

const emit = defineEmits<{
  close: [];
  chooseTheme: [theme: ThemeId];
  chooseWeekStart: [weekStart: WeekStart];
  signOut: [];
  requestEmail: [email: string];
  changePassword: [currentPassword: string, newPassword: string];
  "update:experiments": [experiments: DoExperiments];
}>();

function fieldValue(form: HTMLFormElement, name: string): string {
  const element = form.elements.namedItem(name);
  if (
    element instanceof HTMLInputElement ||
    element instanceof HTMLTextAreaElement
  )
    return element.value;
  return "";
}

function onEmailSubmit(event: Event): void {
  event.preventDefault();
  const target = event.target;
  if (!(target instanceof HTMLFormElement)) return;
  emit("requestEmail", fieldValue(target, "email"));
}

function onPasswordSubmit(event: Event): void {
  event.preventDefault();
  const target = event.target;
  if (!(target instanceof HTMLFormElement)) return;
  emit(
    "changePassword",
    fieldValue(target, "currentPassword"),
    fieldValue(target, "newPassword"),
  );
}

</script>

<template>
  <WtModalShell
    title="Settings"
    :removable="false"
    @close="emit('close')"
    @remove="emit('close')"
  >
    <div class="wt-settings">
      <p class="wt-settings-kicker">Theme</p>
      <div class="wt-theme-grid">
        <button
          v-for="entry in THEMES"
          :key="entry.id"
          type="button"
          class="wt-theme-card"
          :data-theme="entry.id"
          :aria-pressed="theme === entry.id ? 'true' : 'false'"
          @click="emit('chooseTheme', entry.id)"
        >
          <span class="wt-theme-swatches" aria-hidden="true">
            <span class="wt-theme-swatch wt-theme-swatch-primary" />
            <span class="wt-theme-swatch wt-theme-swatch-spark" />
            <span class="wt-theme-swatch wt-theme-swatch-canvas" />
          </span>
          <strong>{{ entry.label }}</strong>
        </button>
      </div>

      <p class="wt-settings-kicker">Account & calendar</p>
      <div class="wt-settings-row">
        <span>Account</span>
        <span class="wt-settings-value">
          <template v-if="verifiedEmail !== null">{{ verifiedEmail }}</template>
          <template v-else-if="who !== null">{{ who }}</template>
          <span
            class="wt-verify-pill"
            :data-verified="verifiedEmail !== null ? 'true' : 'false'"
          >
            {{ verifiedEmail !== null ? "Verified" : "Unverified" }}
          </span>
        </span>
      </div>
      <div class="wt-settings-row">
        <span>Time zone</span>
        <span class="wt-settings-value">
          {{ timeZone === null ? "—" : timeZone }}
        </span>
      </div>
      <div class="wt-settings-row">
        <span>Week starts on</span>
        <span class="wt-week-picks">
          <button
            type="button"
            class="wt-week-pick"
            :aria-pressed="weekStart === 'monday' ? 'true' : 'false'"
            @click="emit('chooseWeekStart', 'monday')"
          >
            Monday
          </button>
          <button
            type="button"
            class="wt-week-pick"
            :aria-pressed="weekStart === 'sunday' ? 'true' : 'false'"
            @click="emit('chooseWeekStart', 'sunday')"
          >
            Sunday
          </button>
        </span>
      </div>

      <form
        id="email-form"
        class="wt-settings-form"
        aria-label="Email address"
        @submit="onEmailSubmit"
      >
        <label
          >Email
          <input name="email" type="email" autocomplete="email" required
        /></label>
        <button type="submit" class="wt-btn" data-kind="primary">
          Send confirmation
        </button>
      </form>
      <form
        id="password-form"
        class="wt-settings-form"
        aria-label="Change password"
        @submit="onPasswordSubmit"
      >
        <label
          >Current password
          <input
            name="currentPassword"
            type="password"
            autocomplete="current-password"
            required
        /></label>
        <label
          >New password
          <input
            name="newPassword"
            type="password"
            autocomplete="new-password"
            required
        /></label>
        <button type="submit" class="wt-btn" data-kind="primary">
          Save password
        </button>
      </form>

      <div v-if="showExperiments" id="experiments-panel">
        <DoExperimentsPanel
          :model-value="experiments"
          @update:model-value="emit('update:experiments', $event)"
        />
      </div>

      <button
        type="button"
        class="wt-menu-row wt-signout"
        @click="emit('signOut')"
      >
        Sign out
      </button>
    </div>
  </WtModalShell>
</template>
