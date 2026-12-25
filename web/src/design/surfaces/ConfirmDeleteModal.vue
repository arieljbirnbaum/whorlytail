<script setup lang="ts">
import WtButton from "../ui/WtButton.vue";

defineProps<{
  planTitle: string;
  summary: string;
}>();

const emit = defineEmits<{
  close: [];
  confirm: [];
}>();
</script>

<template>
  <button
    type="button"
    class="wt-modal-scrim"
    aria-label="Close"
    @click="emit('close')"
  />
  <div class="wt-confirm" role="dialog" aria-label="Delete plan">
    <h2>Delete “{{ planTitle }}”?</h2>
    <p>{{ summary }}</p>
    <div class="wt-confirm-actions">
      <WtButton
        kind="ghost"
        :disabled="false"
        label="Cancel"
        @click="emit('close')"
      >
        Cancel
      </WtButton>
      <WtButton
        kind="danger"
        :disabled="false"
        label="Delete plan"
        @click="emit('confirm')"
      >
        Delete plan
      </WtButton>
    </div>
  </div>
</template>
