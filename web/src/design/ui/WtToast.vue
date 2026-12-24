<script setup lang="ts">
import WtIcon from "./WtIcon.vue";

defineProps<{
  message: string;
  undoLabel: string;
  undoable: boolean;
}>();

const emit = defineEmits<{
  undo: [];
  dismiss: [];
}>();
</script>

<template>
  <div class="wt-toast" role="status">
    <span class="wt-toast-label">{{ message }}</span>
    <button
      v-if="undoable"
      type="button"
      class="wt-toast-undo"
      @click="emit('undo')"
    >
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
