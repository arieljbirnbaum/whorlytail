<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from "vue";
import {
  cycleIntervalMs,
  findCyclePlacement,
  findTrackRow,
  trackOverlapsInterval,
} from "../domain/cycle-geometry.ts";
import type { WireTrackRow } from "../domain/tracks.ts";
import type { ViewActions } from "../ui/contract.ts";
import {
  endpointDraftsFromInterval,
  intervalFromEndpointText,
} from "../ui/cycle-endpoints.ts";
import {
  focusFirst,
  rememberFocus,
  restoreFocus,
  trapTabKey,
} from "../ui/overlay-a11y.ts";

const props = defineProps<{
  cycle: string;
  plan: string;
  timeZone: string;
  tracks: readonly WireTrackRow[];
  actions: ViewActions | null;
}>();

const emit = defineEmits<{
  close: [];
}>();

const startText = ref("");
const endText = ref("");
const error = ref("");
const popoverRoot = useTemplateRef<HTMLElement>("popoverRoot");
const previousFocus = rememberFocus();

function onPopoverKey(event: KeyboardEvent): void {
  const root = popoverRoot.value;
  if (root !== null) trapTabKey(event, root);
  if (event.key !== "Escape") return;
  event.preventDefault();
  emit("close");
}

onMounted(() => {
  const root = popoverRoot.value;
  if (root !== null) focusFirst(root);
});

onBeforeUnmount(() => {
  restoreFocus(previousFocus);
});

const placement = computed(() => findCyclePlacement(props.tracks, props.cycle));

watch(
  () => [props.cycle, props.tracks, props.timeZone],
  () => {
    const found = placement.value;
    if (found === null) return;
    const row = findTrackRow(props.tracks, found.track);
    if (row === null) return;
    const cycle = row.cycles.find((item) => item.cycle === props.cycle);
    if (cycle === undefined) return;
    const drafts = endpointDraftsFromInterval(cycle.interval, props.timeZone);
    if (drafts === null) return;
    startText.value = drafts.start;
    endText.value = drafts.end;
    error.value = "";
  },
  { immediate: true },
);

function onStart(event: Event): void {
  const target = event.target;
  if (!(target instanceof HTMLInputElement)) return;
  startText.value = target.value;
}

function onEnd(event: Event): void {
  const target = event.target;
  if (!(target instanceof HTMLInputElement)) return;
  endText.value = target.value;
}

function onApply(): void {
  const interval = intervalFromEndpointText({
    startText: startText.value,
    endText: endText.value,
    timeZone: props.timeZone,
  });
  if (interval === null) {
    error.value = "Use dates like 15 Dec 2026 · 09:00.";
    return;
  }
  const found = placement.value;
  if (found === null) return;
  const row = findTrackRow(props.tracks, found.track);
  const span = cycleIntervalMs(interval);
  if (row === null || span === null) return;
  if (
    trackOverlapsInterval({
      track: row,
      interval: span,
      ignoreCycle: props.cycle,
    })
  ) {
    error.value = "Those dates overlap another cycle on this track.";
    return;
  }
  props.actions?.setCycleInterval(props.plan, props.cycle, interval);
  emit("close");
}
</script>

<template>
  <section
    ref="popoverRoot"
    class="cycle-endpoint-popover"
    id="cycle-endpoint-popover"
    role="dialog"
    aria-modal="true"
    aria-labelledby="cycle-endpoint-title"
    @keydown="onPopoverKey"
  >
    <header class="cycle-endpoint-head">
      <h2 id="cycle-endpoint-title">Precise cycle endpoints</h2>
      <p class="cycle-endpoint-zone">{{ timeZone }}</p>
    </header>
    <label>
      Start
      <input
        id="cycle-endpoint-start"
        :value="startText"
        aria-label="Cycle start"
        @input="onStart"
      />
    </label>
    <label>
      End
      <input
        id="cycle-endpoint-end"
        :value="endText"
        aria-label="Cycle end"
        @input="onEnd"
      />
    </label>
    <p v-if="error.length > 0" class="cycle-endpoint-error" role="alert">
      {{ error }}
    </p>
    <p class="cycle-endpoint-hint">e.g. 23 Dec 2026 · 23:59</p>
    <div class="cycle-endpoint-acts">
      <button type="button" class="ghost" @click="emit('close')">Close</button>
      <button
        type="button"
        class="primary-act"
        id="cycle-endpoint-apply"
        @click="onApply"
      >
        Apply
      </button>
    </div>
  </section>
</template>
