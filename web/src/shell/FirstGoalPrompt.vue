<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, useTemplateRef } from "vue";
import {
  consumeEscape,
  rememberFocus,
  restoreFocus,
  trapTabKey,
} from "../design/ui/overlay-a11y.ts";

const emit = defineEmits<{
  close: [];
  create: [title: string];
}>();

const title = ref("");
const titleInput = useTemplateRef<HTMLInputElement>("titleInput");
const promptRoot = useTemplateRef<HTMLElement>("promptRoot");
const previousFocus = rememberFocus();

onMounted(() => {
  titleInput.value?.focus();
});

onBeforeUnmount(() => {
  restoreFocus(previousFocus);
});

function onPromptKey(event: KeyboardEvent): void {
  const root = promptRoot.value;
  if (root !== null) trapTabKey(event, root);
}

function onEscape(event: KeyboardEvent): void {
  if (!consumeEscape(event)) return;
  emit("close");
}

function onSubmit(event: Event): void {
  event.preventDefault();
  const next = title.value.trim();
  if (next.length === 0) return;
  emit("create", next);
}
</script>

<template>
  <div
    ref="promptRoot"
    class="first-goal-backdrop"
    id="first-goal-prompt"
    role="dialog"
    aria-modal="true"
    aria-labelledby="first-goal-title"
    @click.self="emit('close')"
    @keydown.escape.stop="onEscape"
    @keydown="onPromptKey"
  >
    <form
      id="first-goal-form"
      class="first-goal-card"
      aria-labelledby="first-goal-title"
      @submit="onSubmit"
    >
      <h2 id="first-goal-title">What's your first goal?</h2>
      <p class="first-goal-copy">
        Press Enter to add. Drag later to schedule.
      </p>
      <label
        >Goal title
        <input
          id="first-goal-title-input"
          ref="titleInput"
          v-model="title"
          name="title"
          aria-label="Goal title"
          autocomplete="off"
          required
      /></label>
      <div class="first-goal-actions">
        <button type="button" class="ghost" @click="emit('close')">
          Close
        </button>
        <button type="submit" class="primary-act">Add goal</button>
      </div>
    </form>
  </div>
</template>
