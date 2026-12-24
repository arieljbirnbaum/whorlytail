<script setup lang="ts">
import WtIcon from "./WtIcon.vue";

defineProps<{
  side: "left" | "right";
  open: boolean;
  label: string;
  unfinished: boolean;
}>();

const emit = defineEmits<{
  toggle: [];
}>();
</script>

<template>
  <button
    type="button"
    class="wt-drawer-handle"
    :class="side === 'left' ? 'wt-drawer-left' : 'wt-drawer-right'"
    :data-open="open ? 'true' : 'false'"
    :aria-label="label"
    :aria-expanded="open ? 'true' : 'false'"
    @click="emit('toggle')"
  >
    <WtIcon name="chevron" :size-px="12" />
    <span v-if="unfinished" class="wt-drawer-pip" aria-hidden="true" />
  </button>
</template>
