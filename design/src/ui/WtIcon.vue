<script setup lang="ts">
import type { IconName } from "../icons.ts";

defineProps<{
  name: IconName;
  sizePx: number;
}>();
</script>

<template>
  <svg
    xmlns="http://www.w3.org/2000/svg"
    :width="sizePx"
    :height="sizePx"
    aria-hidden="true"
    class="wt-icon"
  >
    <use :href="`#wt-icon-${name}`" />
  </svg>
</template>
