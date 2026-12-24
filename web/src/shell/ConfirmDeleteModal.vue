<script setup lang="ts">
import WtButton from "../design/ui/WtButton.vue";
import WtModalShell from "../design/ui/WtModalShell.vue";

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
  <WtModalShell
    :title="title"
    :removable="false"
    dialog-id="confirm-delete"
    @close="emit('cancel')"
  >
    <p>{{ summary }}</p>
    <template #footer>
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
    </template>
  </WtModalShell>
</template>
