<script setup lang="ts">
import { type GoalState, stateIcon } from "./state.ts";
import WtIcon from "./WtIcon.vue";

const props = defineProps<{
  state: GoalState;
}>();

const emit = defineEmits<{
  toggle: [];
}>();
</script>

<template>
  <button
    type="button"
    class="wt-glyph"
    :data-state="props.state"
    :aria-label="props.state"
    @click.stop="emit('toggle')"
  >
    <WtIcon :name="stateIcon(props.state)" :size-px="14" />
  </button>
</template>
