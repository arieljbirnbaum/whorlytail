<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref } from "vue";
import WtIcon from "../../src/design/ui/WtIcon.vue";
import {
  accentBg,
  accentVar,
  CALENDAR_CANVAS_PX,
  CALENDAR_SCROLL_PAD_PX,
  type CadenceTick,
  cadenceOf,
  durationToPx,
  nowCanvasPx,
  TRACK_HEADER_PX,
  type TrackFixture,
  ticksFor,
  timeToPx,
} from "./model.ts";
import { filteredTracks, planForTrack, useReferenceStore } from "./store.ts";

const store = useReferenceStore();
const scroller = ref<HTMLElement | null>(null);
const hud = ref<HTMLElement | null>(null);
const nowVisible = ref(!store.layout.nowOffscreen);
const nowDir = ref<"up" | "down">(store.layout.nowOffscreen ? "up" : "down");
const scrollTop = ref(0);
const hudLeft = ref(8);
let resizeObserver: ResizeObserver | null = null;

const tracks = computed(() => filteredTracks(store));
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

function visibleTicks(track: TrackFixture): CadenceTick[] {
  return ticksFor(cadenceOf(track)).filter((tick) => {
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

async function placeInitialScroll(): Promise<void> {
  await nextTick();
  const node = scroller.value;
  if (node === null) return;
  if (node.clientHeight === 0) {
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => resolve());
    });
  }
  if (store.layout.nowOffscreen) {
    node.scrollTop = nowLineTop + 72;
  } else {
    node.scrollTop = Math.max(0, nowLineTop - node.clientHeight * 0.62);
  }
  refreshNowVisibility();
}

onMounted(async () => {
  await placeInitialScroll();
  const node = scroller.value;
  if (node === null) return;
  resizeObserver = new ResizeObserver(() => {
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
      @scroll="refreshNowVisibility"
    >
      <div class="wt-tracks" :style="{ height: `${canvasHeight}px` }">
        <article
          v-for="track in tracks"
          :key="track.id"
          class="wt-track"
          :data-visibility="planForTrack(store, track)?.visibility ?? 'show'"
        >
          <header class="wt-track-label">
            <span
              class="wt-dot"
              :style="{ background: accentVar(planForTrack(store, track)?.accent ?? 'teal') }"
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
              borderColor: accentVar(planForTrack(store, track)?.accent ?? 'teal'),
              background: accentBg(planForTrack(store, track)?.accent ?? 'teal'),
            }"
            @click="store.selectedCycleId = cycle.id; store.modal = 'cycle'"
          >
            <span class="wt-cycle-head">
              <h3>{{ cycle.title }}</h3>
              <p>{{ cycle.when }}</p>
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
      v-if="!nowVisible && !(store.layout.mobile && store.trayOpen)"
      ref="hud"
      type="button"
      class="wt-now-hud"
      :data-dir="nowDir"
      :style="{ left: `${hudLeft}px` }"
      @click="jumpToNow"
    >
      <span class="wt-now-pill">Now · 15:30</span>
      <WtIcon
        name="now-arrow"
        :size-px="18"
        class="wt-now-arrow"
        :data-dir="nowDir"
      />
    </button>
  </div>
</template>
