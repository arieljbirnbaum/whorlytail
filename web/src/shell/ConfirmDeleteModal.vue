<script setup lang="ts">
import WtButton from "../design/ui/WtButton.vue";

defineProps<{
  title: string;
  summary: string;
  confirmLabel: string;
}>();

const emit = defineEmits<{
  cancel: [];
  confirm: [];
}>();
</script>

<template>
  <button
    type="button"
    class="wt-modal-scrim"
    aria-label="Close"
    @click="emit('cancel')"
  />
  <div class="wt-confirm" role="dialog" :aria-label="title">
    <h2>{{ title }}</h2>
    <p>{{ summary }}</p>
    <div class="wt-confirm-actions">
      <WtButton
        kind="ghost"
        :disabled="false"
        label="Cancel"
        @click="emit('cancel')"
      >
        Cancel
      </WtButton>
      <WtButton
        kind="danger"
        :disabled="false"
        :label="confirmLabel"
        @click="emit('confirm')"
      >
        {{ confirmLabel }}
      </WtButton>
    </div>
  </div>
</template>
