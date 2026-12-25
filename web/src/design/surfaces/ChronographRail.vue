<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from "vue";
import {
  accentVar,
  type CalendarTrack,
  CHRONO_CANVAS_PX,
  type CycleFixture,
  cadenceOf,
  durationToPx,
  NOW_MIN,
  nowCanvasPx,
  timeToPx,
} from "../model.ts";

const props = defineProps<{
  tracks: ReadonlyArray<CalendarTrack>;
  mobile: boolean;
  leftDrawer: boolean;
  chronoPeek: number;
}>();

const emit = defineEmits<{
  "update:chronoPeek": [peek: number];
}>();

const rail = ref<HTMLElement | null>(null);
const peekOrigin = ref<number | null>(null);
const tracks = computed(() => {
  const all = props.tracks.filter((track) => track.visibility !== "hide");
  if (props.mobile && !props.leftDrawer) {
    return all.slice(-2);
  }
  return all;
});
const nowTop = nowCanvasPx(CHRONO_CANVAS_PX);
const headerOffset = ref(30);
const empty = computed(() =>
  tracks.value.every((track) => track.cycles.length === 0),
);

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

function widthFor(index: number, total: number): number {
  if (props.mobile && !props.leftDrawer) {
    if (index === total - 1) return 72;
    return 48;
  }
  const fromRight = total - 1 - index;
  return 96 + index * 36 + props.chronoPeek * (fromRight + 1) * 16;
}

function peekFromDelta(deltaPx: number): number {
  const next = deltaPx / 180;
  if (next < 0) return 0;
  if (next > 1) return 1;
  return next;
}

function onPeekStart(event: PointerEvent): void {
  peekOrigin.value = event.clientX;
}

function onPeekMove(event: PointerEvent): void {
  const origin = peekOrigin.value;
  if (origin === null) return;
  emit("update:chronoPeek", peekFromDelta(event.clientX - origin));
}

function onPeekEnd(): void {
  peekOrigin.value = null;
}

function isPast(cycle: CycleFixture): boolean {
  return cycle.startMin + cycle.durationMin < NOW_MIN;
}

function isFuture(cycle: CycleFixture): boolean {
  return cycle.startMin > NOW_MIN;
}

function fluidFill(cycle: CycleFixture): number {
  const end = cycle.startMin + cycle.durationMin;
  if (isPast(cycle) || isFuture(cycle)) return 0;
  if (NOW_MIN <= cycle.startMin) return 0;
  if (NOW_MIN >= end) return 0;
  return ((end - NOW_MIN) / cycle.durationMin) * 100;
}

function vesselTop(
  cadence: ReturnType<typeof cadenceOf>,
  startMin: number,
): number {
  return timeToPx(cadence, startMin, CHRONO_CANVAS_PX);
}

function vesselHeight(
  cadence: ReturnType<typeof cadenceOf>,
  durationMin: number,
): number {
  return Math.max(72, durationToPx(cadence, durationMin, CHRONO_CANVAS_PX));
}

function fluidHeightPx(
  cycle: CycleFixture,
  cadence: ReturnType<typeof cadenceOf>,
): number {
  if (fluidFill(cycle) === 0) return 0;
  const top = vesselTop(cadence, cycle.startMin);
  const height = vesselHeight(cadence, cycle.durationMin);
  return Math.max(0, Math.min(height, top + height - nowTop));
}

function fluidTopPx(
  cycle: CycleFixture,
  cadence: ReturnType<typeof cadenceOf>,
): number {
  if (fluidFill(cycle) === 0) {
    return vesselHeight(cadence, cycle.durationMin);
  }
  return Math.max(0, nowTop - vesselTop(cadence, cycle.startMin));
}

function fillPercent(
  cycle: CycleFixture,
  cadence: ReturnType<typeof cadenceOf>,
): number {
  const height = vesselHeight(cadence, cycle.durationMin);
  if (height === 0) return 0;
  return (fluidHeightPx(cycle, cadence) / height) * 100;
}

onMounted(async () => {
  await nextTick();
  measureHeaderOffset();
  const node = rail.value;
  if (node === null) return;
  node.scrollTop = Math.max(
    0,
    nowTop + headerOffset.value - node.clientHeight / 2,
  );
});

watch(tracks, async () => {
  await nextTick();
  measureHeaderOffset();
});
</script>

<template>
  <aside
    ref="rail"
    class="wt-chrono"
    :data-empty="empty ? 'true' : 'false'"
    :data-pulled="leftDrawer ? 'true' : 'false'"
    @pointerdown="onPeekStart"
    @pointermove="onPeekMove"
    @pointerup="onPeekEnd"
    @pointercancel="onPeekEnd"
  >
    <div class="wt-chrono-tracks">
      <article
        v-for="(track, index) in tracks"
        :key="track.id"
        class="wt-chrono-track"
        :style="{ width: `${widthFor(index, tracks.length)}px` }"
      >
        <header>{{ track.label }}</header>
        <div
          class="wt-chrono-canvas"
          :style="{ minHeight: `${CHRONO_CANVAS_PX}px` }"
        >
          <div
            v-for="cycle in track.cycles"
            :key="cycle.id"
            class="wt-vessel"
            :data-unfinished="cycle.unfinished ? 'true' : 'false'"
            :data-past="isPast(cycle) ? 'true' : 'false'"
            :data-future="isFuture(cycle) ? 'true' : 'false'"
            :style="{
              top: `${vesselTop(cadenceOf(track), cycle.startMin)}px`,
              height: `${vesselHeight(cadenceOf(track), cycle.durationMin)}px`,
              borderColor: accentVar(track.accent),
              '--fill': `${fillPercent(cycle, cadenceOf(track))}%`,
            }"
          >
            <span class="wt-vessel-title">{{ cycle.title }}</span>
            <span class="wt-vessel-when">{{ cycle.when }}</span>
            <span
              class="wt-vessel-fluid"
              :style="{
                top: `${fluidTopPx(cycle, cadenceOf(track))}px`,
                background: accentVar(track.accent),
              }"
            />
            <span v-if="!empty" class="wt-vessel-pill">{{ cycle.remaining }}</span>
          </div>
        </div>
      </article>
      <div
        class="wt-now-line wt-chrono-meniscus"
        :style="{ top: `${nowTop + headerOffset}px` }"
      />
    </div>
  </aside>
</template>
