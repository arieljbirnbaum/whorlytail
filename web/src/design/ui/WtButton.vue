<script setup lang="ts">
defineProps<{
  kind: "primary" | "ghost" | "danger" | "icon";
  disabled: boolean;
  label: string;
}>();

const emit = defineEmits<{
  click: [];
}>();
</script>

<template>
  <button
    type="button"
    class="wt-btn"
    :data-kind="kind"
    :disabled="disabled"
    :aria-label="label"
    @click="emit('click')"
  >
    <slot />
  </button>
</template>
