<script setup lang="ts">
import WtIcon from "./WtIcon.vue";

defineProps<{
  visible: boolean;
  direction: "up" | "down";
  label: string;
}>();

const emit = defineEmits<{
  jump: [];
}>();
</script>

<template>
  <button
    v-if="visible"
    type="button"
    class="wt-now-hud"
    :data-dir="direction"
    @click="emit('jump')"
  >
    <span class="wt-now-pill">{{ label }}</span>
    <WtIcon
      name="now-arrow"
      :size-px="18"
      class="wt-now-arrow"
      :data-dir="direction"
    />
  </button>
</template>
