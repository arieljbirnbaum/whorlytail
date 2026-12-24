<script setup lang="ts">
import WtIcon from "./WtIcon.vue";

defineProps<{
  title: string;
  removable: boolean;
}>();

const emit = defineEmits<{
  close: [];
  remove: [];
}>();
</script>

<template>
  <button
    type="button"
    class="wt-modal-scrim"
    aria-label="Close"
    @click="emit('close')"
  />
  <div class="wt-modal" role="dialog" :aria-label="title">
    <header class="wt-modal-head">
      <slot name="header">
        <strong>{{ title }}</strong>
      </slot>
      <button
        type="button"
        class="wt-icon-btn"
        aria-label="Close"
        @click="emit('close')"
      >
        <WtIcon name="close" :size-px="16" />
      </button>
    </header>
    <div class="wt-modal-body">
      <slot />
    </div>
    <footer class="wt-modal-foot">
      <button
        v-if="removable"
        type="button"
        class="wt-icon-btn"
        aria-label="Delete"
        @click="emit('remove')"
      >
        <WtIcon name="trash" :size-px="16" />
      </button>
      <slot name="footer" />
    </footer>
  </div>
</template>
