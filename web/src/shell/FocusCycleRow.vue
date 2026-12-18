<script setup lang="ts">
import { shortId, type ReviewableCycle } from "../domain/focus.ts";

defineProps<{
  entry: ReviewableCycle;
}>();

const emit = defineEmits<{
  openReview: [];
}>();
</script>

<template>
  <article
    class="focus-row focus-cycle-row"
    :data-cycle="entry.cycle"
    data-band="ub"
    data-row-kind="reviewable-cycle"
  >
    <div class="focus-row-main">
      <p class="focus-cycle-label">
        Review · {{ shortId(entry.cycle) }}
        <span class="focus-cycle-meta">
          · {{ entry.unfinishedCount }} unfinished
        </span>
      </p>
      <button type="button" class="primary-act" @click="emit('openReview')">
        Open Review
      </button>
    </div>
  </article>
</template>
