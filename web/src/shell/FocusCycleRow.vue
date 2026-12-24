<script setup lang="ts">
import type { ReviewableCycle } from "../domain/focus.ts";

defineProps<{
  entry: ReviewableCycle;
  label: string;
}>();

const emit = defineEmits<{
  openReview: [];
}>();
</script>

<template>
  <article
    class="focus-row focus-cycle-row"
    :data-cycle="entry.cycle"
    data-band="unfinished"
    data-row-kind="reviewable-cycle"
  >
    <div class="focus-row-main">
      <p class="focus-cycle-label">
        Review · {{ label }}
        <span class="focus-cycle-meta">
          · {{ entry.unfinishedCount }} unfinished
        </span>
      </p>
      <button type="button" class="primary-act" @click="emit('openReview')">
        Review cycle →
      </button>
    </div>
  </article>
</template>
