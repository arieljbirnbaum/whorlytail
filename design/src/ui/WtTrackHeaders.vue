<script setup lang="ts">
export type TrackHeader = {
  readonly track: string;
  readonly label: string;
  readonly scale: string;
  readonly x: number;
  readonly width: number;
  readonly visible: boolean;
  readonly accent: string;
};

defineProps<{
  headers: readonly TrackHeader[];
}>();
</script>

<template>
  <div class="wt-track-headers" aria-hidden="true">
    <header
      v-for="header in headers"
      v-show="header.visible"
      :key="header.track"
      class="wt-track-label"
      :style="{
        left: `${header.x}px`,
        width: `${header.width}px`,
      }"
    >
      <span class="wt-dot" :style="{ background: header.accent }" />
      <span class="wt-track-name">{{ header.label }}</span>
      <span class="wt-track-scale">{{ header.scale }}</span>
    </header>
  </div>
</template>
