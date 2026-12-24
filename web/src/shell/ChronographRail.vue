<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from "vue";
import {
  planAccentOverride,
  planAccentSolidVar,
} from "../design/plan-accent.ts";
import type { PlanAccentId } from "../design/tokens.ts";
import type { GoalRecord } from "../domain/goals.ts";
import type { SchedulePlacement } from "../domain/schedule.ts";
import type { WireTrackRow } from "../domain/tracks.ts";
import {
  chronographPeekFromDrag,
  layoutChronograph,
} from "../scene/chronograph-layout.ts";

const props = defineProps<{
  tracks: readonly WireTrackRow[];
  schedule: readonly SchedulePlacement[];
  goals: ReadonlyMap<string, GoalRecord>;
  nowMs: number;
  timeZone: string | null;
  planId: string | null;
  planAccents: ReadonlyMap<string, PlanAccentId>;
  mobile: boolean;
  pulled: boolean;
  peek: number;
}>();

const emit = defineEmits<{
  "update:peek": [peek: number];
}>();

const rail = ref<HTMLElement | null>(null);
const peekOrigin = ref<number | null>(null);
const peekStart = ref(0);
const peekPointer = ref<number | null>(null);
const headerOffset = ref(30);

const layout = computed(() => {
  const zone = props.timeZone;
  if (zone === null) {
    return {
      tracks: [],
      nowTopPx: 0,
      canvasPx: 720,
      empty: true,
    };
  }
  return layoutChronograph({
    tracks: props.tracks,
    schedule: props.schedule,
    goals: props.goals,
    nowMs: props.nowMs,
    timeZone: zone,
    peek: props.peek,
    mobile: props.mobile,
    pulled: props.pulled,
  });
});

const accent = computed(() =>
  props.planId === null
    ? "var(--wt-primary)"
    : planAccentSolidVar(
        props.planId,
        planAccentOverride(props.planId, props.planAccents),
      ),
);

const railWidthPx = computed(() => {
  let width = 0;
  for (const track of layout.value.tracks) width += track.widthPx;
  return width;
});

const railStyle = computed(() => {
  if (props.mobile) return {};
  if (props.peek <= 0) return {};
  return { width: `${railWidthPx.value}px` };
});

function measureHeaderOffset(): void {
  const node = rail.value;
  if (node === null) return;
  const tracksNode = node.querySelector(".wt-chrono-tracks");
  const canvas = node.querySelector(".wt-chrono-canvas");
  if (!(tracksNode instanceof HTMLElement) || !(canvas instanceof HTMLElement)) {
    return;
  }
  headerOffset.value =
    canvas.getBoundingClientRect().top - tracksNode.getBoundingClientRect().top;
}

function scrollNowIntoView(): void {
  const node = rail.value;
  if (node === null) return;
  node.scrollTop = Math.max(
    0,
    layout.value.nowTopPx + headerOffset.value - node.clientHeight / 2,
  );
}

function releasePeekPointer(): void {
  const node = rail.value;
  const pointer = peekPointer.value;
  peekOrigin.value = null;
  peekPointer.value = null;
  if (node === null || pointer === null) return;
  if (node.hasPointerCapture(pointer)) node.releasePointerCapture(pointer);
}

function onPeekStart(event: PointerEvent): void {
  const node = rail.value;
  if (node === null) return;
  node.setPointerCapture(event.pointerId);
  peekPointer.value = event.pointerId;
  peekOrigin.value = event.clientX;
  peekStart.value = props.peek;
}

function onPeekMove(event: PointerEvent): void {
  const origin = peekOrigin.value;
  if (origin === null) return;
  emit(
    "update:peek",
    chronographPeekFromDrag({
      startPeek: peekStart.value,
      deltaPx: event.clientX - origin,
    }),
  );
}

function onPeekEnd(): void {
  if (peekOrigin.value === null) return;
  releasePeekPointer();
  if (props.peek < 0.45) emit("update:peek", 0);
  else emit("update:peek", 1);
}

function onPeekCancel(): void {
  if (peekOrigin.value === null) return;
  const start = peekStart.value;
  releasePeekPointer();
  emit("update:peek", start);
}

onMounted(async () => {
  await nextTick();
  measureHeaderOffset();
  scrollNowIntoView();
});

watch(
  () => [props.tracks, props.peek, props.pulled, props.nowMs],
  async () => {
    await nextTick();
    measureHeaderOffset();
    if (props.pulled) scrollNowIntoView();
  },
);
</script>

<template>
  <aside
    ref="rail"
    class="wt-chrono"
    id="chronograph"
    :data-empty="layout.empty ? 'true' : 'false'"
    :data-pulled="pulled ? 'true' : 'false'"
    :data-mobile="mobile ? 'true' : 'false'"
    :data-peeked="peek > 0 ? 'true' : 'false'"
    :style="railStyle"
    @pointerdown="onPeekStart"
    @pointermove="onPeekMove"
    @pointerup="onPeekEnd"
    @pointercancel="onPeekCancel"
  >
    <div class="wt-chrono-tracks">
      <article
        v-for="track in layout.tracks"
        :key="track.track"
        class="wt-chrono-track"
        :style="{ width: `${track.widthPx}px` }"
        :data-track="track.track"
      >
        <header>{{ track.label }}</header>
        <div
          class="wt-chrono-canvas"
          :style="{ minHeight: `${layout.canvasPx}px` }"
        >
          <div
            v-for="cycle in track.cycles"
            :key="cycle.cycle"
            class="wt-vessel"
            :data-cycle="cycle.cycle"
            :data-unfinished="cycle.unfinished ? 'true' : 'false'"
            :data-past="cycle.phase === 'past' ? 'true' : 'false'"
            :data-future="cycle.phase === 'future' ? 'true' : 'false'"
            :style="{
              top: `${cycle.topPx}px`,
              height: `${cycle.heightPx}px`,
              borderColor: cycle.unfinished ? 'var(--wt-danger)' : accent,
            }"
          >
            <span class="wt-vessel-title">{{ cycle.title }}</span>
            <span class="wt-vessel-when">{{ cycle.when }}</span>
            <span
              class="wt-vessel-fluid"
              :style="{
                top: `${cycle.fluidTopPx}px`,
                height: `${cycle.fluidHeightPx}px`,
                background: accent,
              }"
            />
            <span
              v-if="cycle.remaining.length > 0"
              class="wt-vessel-pill"
            >{{ cycle.remaining }} left</span>
          </div>
        </div>
      </article>
      <div
        class="wt-now-line wt-chrono-meniscus"
        :style="{ top: `${layout.nowTopPx + headerOffset}px` }"
      />
    </div>
  </aside>
</template>
