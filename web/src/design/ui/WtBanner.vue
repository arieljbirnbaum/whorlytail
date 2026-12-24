<script setup lang="ts">
import WtIcon from "./WtIcon.vue";

defineProps<{
  message: string;
  retryable: boolean;
}>();

const emit = defineEmits<{
  retry: [];
  dismiss: [];
}>();
</script>

<template>
  <div class="wt-banner" id="notice" role="alert">
    <WtIcon name="warning" :size-px="16" />
    <span>{{ message }}</span>
    <button
      v-if="retryable"
      type="button"
      class="wt-banner-retry"
      id="retry-load"
      @click="emit('retry')"
    >
      Retry now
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
