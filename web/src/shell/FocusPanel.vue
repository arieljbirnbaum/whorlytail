<script setup lang="ts">
defineProps<{
  goalCount: number;
}>();
</script>

<template>
  <div class="focus-panel" id="focus-panel">
    <div class="do" id="goal-list" aria-label="Focus">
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
  </div>
</template>
