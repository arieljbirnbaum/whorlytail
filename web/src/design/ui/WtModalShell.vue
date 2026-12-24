<script setup lang="ts">
import { nextTick, onMounted, useTemplateRef } from "vue";
import { consumeEscape, focusFirst, trapTabKey } from "./overlay-a11y.ts";
import WtIcon from "./WtIcon.vue";

defineProps<{
  title: string;
  removable: boolean;
  dialogId: string;
}>();

const emit = defineEmits<{
  close: [];
  remove: [];
}>();

const dialog = useTemplateRef<HTMLElement>("dialog");

function onKey(event: KeyboardEvent): void {
  const root = dialog.value;
  if (root !== null) trapTabKey(event, root);
  if (!consumeEscape(event)) return;
  emit("close");
}

onMounted(async () => {
  await nextTick();
  const root = dialog.value;
  if (root !== null) focusFirst(root);
});
</script>

<template>
  <button
    type="button"
    class="wt-modal-scrim"
    aria-label="Close"
    @click="emit('close')"
  />
  <div
    :id="dialogId"
    ref="dialog"
    class="wt-modal"
    role="dialog"
    aria-modal="true"
    :aria-label="title"
    tabindex="-1"
    @keydown="onKey"
  >
    <header class="wt-modal-head">
      <slot name="header">
        <strong>{{ title }}</strong>
      </slot>
      <button
        :id="`${dialogId}-close`"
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
