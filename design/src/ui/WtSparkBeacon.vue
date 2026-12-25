<script setup lang="ts">
defineProps<{
  active: boolean;
}>();
</script>

<template>
  <span class="wt-beacon-wrap" :class="{ 'wt-beacon': active }">
    <slot />
  </span>
</template>
