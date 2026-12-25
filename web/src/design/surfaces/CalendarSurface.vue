<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref } from "vue";
import {
  accentBg,
  accentVar,
  CALENDAR_CANVAS_PX,
  CALENDAR_SCROLL_PAD_PX,
  type CadenceTick,
  type CalendarTrack,
  cadenceOf,
  durationToPx,
  nowCanvasPx,
  TRACK_HEADER_PX,
  timeToPx,
} from "../model.ts";
import WtIcon from "../ui/WtIcon.vue";

const props = defineProps<{
  tracks: ReadonlyArray<CalendarTrack>;
  nowLabel: string;
  mobile: boolean;
  trayOpen: boolean;
  nowOffscreen: boolean;
}>();

const emit = defineEmits<{
  selectCycle: [cycleId: string];
}>();

const scroller = ref<HTMLElement | null>(null);
const hud = ref<HTMLElement | null>(null);
const nowVisible = ref(!props.nowOffscreen);
const nowDir = ref<"up" | "down">(props.nowOffscreen ? "up" : "down");
const scrollTop = ref(0);
const hudLeft = ref(8);
const userMovedScroll = ref(false);
let resizeObserver: ResizeObserver | null = null;
let placingScroll = false;

const tracks = computed(() =>
  props.tracks.filter((track) => track.visibility !== "hide"),
);
const nowTop = nowCanvasPx(CALENDAR_CANVAS_PX);
const canvasHeight =
  CALENDAR_SCROLL_PAD_PX +
  TRACK_HEADER_PX +
  CALENDAR_CANVAS_PX +
  CALENDAR_SCROLL_PAD_PX;
const nowLineTop = CALENDAR_SCROLL_PAD_PX + nowTop + TRACK_HEADER_PX;

function axisTop(px: number): number {
  return CALENDAR_SCROLL_PAD_PX + px + TRACK_HEADER_PX;
}

function cycleTop(cadence: ReturnType<typeof cadenceOf>, startMin: number): number {
  return axisTop(timeToPx(cadence, startMin, CALENDAR_CANVAS_PX));
}

function visibleTicks(track: CalendarTrack): CadenceTick[] {
  return track.ticks.filter((tick) => {
    const top = timeToPx(cadenceOf(track), tick.atMin, CALENDAR_CANVAS_PX);
    return top >= 0 && top <= CALENDAR_CANVAS_PX;
  });
}

function cycleHeight(
  cadence: ReturnType<typeof cadenceOf>,
  durationMin: number,
): number {
  return Math.max(56, durationToPx(cadence, durationMin, CALENDAR_CANVAS_PX));
}

function refreshNowVisibility(): void {
  const node = scroller.value;
  if (node === null) return;
  const top = node.scrollTop;
  const bottom = top + node.clientHeight;
  const line = nowLineTop;
  scrollTop.value = top;
  nowVisible.value = line >= top + 36 && line <= bottom - 36;
  nowDir.value = line < top + 36 ? "up" : "down";
  void nextTick().then(() => {
    placeHud();
  });
}

function placeHud(): void {
  if (nowVisible.value) return;
  const scrollerNode = scroller.value;
  const hudNode = hud.value;
  if (scrollerNode === null || hudNode === null) return;
  const wrap = scrollerNode.closest(".wt-calendar-wrap");
  if (!(wrap instanceof HTMLElement)) return;
  const wrapBox = wrap.getBoundingClientRect();
  const hudBox = hudNode.getBoundingClientRect();
  const hudW = Math.max(hudBox.width, 1);
  const hudH = Math.max(hudBox.height, 1);
  const bandTop =
    nowDir.value === "up" ? wrapBox.top + 44 : wrapBox.bottom - 16 - hudH;
  const bandBot = bandTop + hudH;
  const pad = 4;
  const blockers = [...wrap.querySelectorAll(".wt-cycle")]
    .map((el) => el.getBoundingClientRect())
    .filter((box) => box.bottom > bandTop - pad && box.top < bandBot + pad);
  const minX = 8;
  const maxX = Math.max(minX, wrapBox.width - hudW - 8);
  const fits = (x: number): boolean => {
    const left = wrapBox.left + x;
    const right = left + hudW;
    return blockers.every(
      (box) => right <= box.left - pad || left >= box.right + pad,
    );
  };
  const trackStarts = [...wrap.querySelectorAll(".wt-track")].map((el) => {
    const box = el.getBoundingClientRect();
    return Math.max(minX, box.left - wrapBox.left + 8);
  });
  const candidates = [...trackStarts, minX];
  for (let x = minX; x <= maxX; x += 2) {
    candidates.push(x);
  }
  const chosen = candidates.find((x) => x >= minX && x <= maxX && fits(x));
  hudLeft.value = chosen ?? minX;
}

const nowOverlayTop = computed(() => nowLineTop - scrollTop.value);

function jumpToNow(): void {
  const node = scroller.value;
  if (node === null) return;
  node.scrollTop = Math.max(0, nowLineTop - node.clientHeight / 2);
  refreshNowVisibility();
}

async function waitForScrollerHeight(node: HTMLElement): Promise<void> {
  for (let attempt = 0; attempt < 12; attempt += 1) {
    if (node.clientHeight > 0) return;
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => resolve());
    });
  }
}

async function placeInitialScroll(): Promise<void> {
  await nextTick();
  const node = scroller.value;
  if (node === null) return;
  await waitForScrollerHeight(node);
  placingScroll = true;
  if (props.nowOffscreen) {
    node.scrollTop = nowLineTop + 72;
  } else {
    node.scrollTop = Math.max(0, nowLineTop - node.clientHeight / 2);
  }
  refreshNowVisibility();
  placingScroll = false;
}

function onCalendarScroll(): void {
  if (!placingScroll) userMovedScroll.value = true;
  refreshNowVisibility();
}

onMounted(async () => {
  await placeInitialScroll();
  const node = scroller.value;
  if (node === null) return;
  resizeObserver = new ResizeObserver(() => {
    if (!userMovedScroll.value) {
      void placeInitialScroll();
      return;
    }
    refreshNowVisibility();
  });
  resizeObserver.observe(node);
});

onUnmounted(() => {
  resizeObserver?.disconnect();
  resizeObserver = null;
});
</script>

<template>
  <div class="wt-calendar-wrap">
    <section
      ref="scroller"
      class="wt-calendar"
      @scroll="onCalendarScroll"
    >
      <div class="wt-tracks" :style="{ height: `${canvasHeight}px` }">
        <p v-if="tracks.length === 0" class="wt-empty">
          <strong>No tracks yet</strong>
          Cycles appear here once this plan has a track.
        </p>
        <article
          v-for="track in tracks"
          :key="track.id"
          class="wt-track"
          :data-visibility="track.visibility"
        >
          <header class="wt-track-label">
            <span
              class="wt-dot"
              :style="{ background: accentVar(track.accent) }"
            />
            {{ track.label }}
            <span class="wt-track-scale">{{ track.scale }}</span>
          </header>
          <div
            v-for="tick in visibleTicks(track)"
            :key="`${track.id}-${tick.label}-${tick.atMin}`"
            class="wt-tick"
            :data-major="tick.major ? 'true' : 'false'"
            :style="{
              top: `${axisTop(timeToPx(cadenceOf(track), tick.atMin, CALENDAR_CANVAS_PX))}px`,
            }"
          >
            {{ tick.label }}
          </div>
          <button
            v-for="cycle in track.cycles"
            :key="cycle.id"
            type="button"
            class="wt-cycle"
            :data-unfinished="cycle.unfinished ? 'true' : 'false'"
            :style="{
              top: `${cycleTop(cadenceOf(track), cycle.startMin)}px`,
              height: `${cycleHeight(cadenceOf(track), cycle.durationMin)}px`,
              borderColor: accentVar(track.accent),
              background: accentBg(track.accent),
            }"
            @click="emit('selectCycle', cycle.id)"
          >
            <span class="wt-cycle-head">
              <h3>{{ cycle.title }}</h3>
              <p v-if="cycle.when !== cycle.title">{{ cycle.when }}</p>
            </span>
            <ul>
              <li v-for="goal in cycle.goals" :key="goal">
                <span class="wt-mini-dot" />
                {{ goal }}
              </li>
            </ul>
          </button>
        </article>
      </div>
    </section>
    <div
      v-if="nowVisible"
      class="wt-now-line wt-now-overlay"
      :style="{ top: `${nowOverlayTop}px` }"
    />
    <button
      v-if="!nowVisible && !(mobile && trayOpen)"
      ref="hud"
      type="button"
      class="wt-now-hud"
      :data-dir="nowDir"
      :style="{ left: `${hudLeft}px` }"
      @click="jumpToNow"
    >
      <span class="wt-now-pill">{{ nowLabel }}</span>
      <WtIcon
        name="now-arrow"
        :size-px="18"
        class="wt-now-arrow"
        :data-dir="nowDir"
      />
    </button>
  </div>
</template>
