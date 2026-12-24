<script setup lang="ts">
defineProps<{
  message: string;
  undoLabel: string;
}>();

import WtIcon from "./WtIcon.vue";

const emit = defineEmits<{
  undo: [];
  dismiss: [];
}>();
</script>

<template>
  <div class="wt-toast" role="status">
    <span>{{ message }}</span>
    <button type="button" class="wt-toast-undo" @click="emit('undo')">
      {{ undoLabel }}
    </button>
    <button
      type="button"
      class="wt-icon-btn"
      aria-label="Dismiss"
      @click="emit('dismiss')"
    >
      <WtIcon name="close" :size-px="14" />
    </button>
  </div>
</template>
