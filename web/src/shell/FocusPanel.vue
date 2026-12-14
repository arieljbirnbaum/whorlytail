<script setup lang="ts">
defineProps<{
  goalCount: number;
}>();
</script>

<template>
  <aside class="focus-hud" id="focus-panel" aria-label="Focus">
    <div class="do" id="goal-list">
      <p class="empty" id="goal-empty">
        Focus bands land in a later slice.
        <template v-if="goalCount > 0">
          {{ goalCount }} goal{{ goalCount === 1 ? "" : "s" }} in this plan.
        </template>
        <template v-else>
          No goals yet — add one from the tray on Plan.
        </template>
      </p>
    </div>
    <slot />
  </aside>
</template>
