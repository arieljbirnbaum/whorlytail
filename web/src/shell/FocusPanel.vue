<script setup lang="ts">
import {
  computed,
  nextTick,
  onMounted,
  onUnmounted,
  ref,
  watch,
} from "vue";
import { boardHasNoCycles } from "../domain/board-empty.ts";
import type { DependencyEdge } from "../domain/dependencies.ts";
import {
  bandKey,
  type DoBandId,
  type DoExperiments,
  type DoPlacement,
  findCurrentCycles,
  layoutDo,
} from "../domain/do.ts";
import {
  focusMarkers,
  focusNeighbors,
  isGoalBlocked,
  layoutFocusBands,
  nextCycleForPunt,
  overduePlacements,
  type ReviewableCycle,
  reviewableCycles,
} from "../domain/focus.ts";
import type { GoalRecord, GoalState } from "../domain/goals.ts";
import type { ParentLink } from "../domain/parents.ts";
import type { ReviewPlanNotes } from "../domain/review.ts";
import type { DueRow, SchedulePlacement } from "../domain/schedule.ts";
import type { WireTrackRow } from "../domain/tracks.ts";
import type { IntentBus } from "../intent/bus.ts";
import type { ViewActions } from "../ui/contract.ts";
import { cyclePlaceLabel, dueTetherLabel } from "../ui/labels.ts";
import FocusBandSection from "./FocusBandSection.vue";
import FocusCycleRemark from "./FocusCycleRemark.vue";
import FocusCycleRow from "./FocusCycleRow.vue";
import FocusDepthDialog from "./FocusDepthDialog.vue";
import FocusGoalRow from "./FocusGoalRow.vue";

/** Ignore mobile browser-chrome height wobble while scrolling. */
const VIEWPORT_RESIZE_SLACK_PX = 120;
const VIEWPORT_RESIZE_DEBOUNCE_MS = 200;
const ROW_HEIGHT_PX = 72;
const SHORT_PAST_COUNT = 5;
const NEIGHBOR_BACK_CAP = 32;
const CLOCK_TICK_MS = 30_000;

const props = defineProps<{
  plan: string | null;
  open: boolean;
  goals: ReadonlyMap<string, GoalRecord>;
  blocks: readonly DependencyEdge[];
  parents: readonly ParentLink[];
  tracks: readonly WireTrackRow[];
  schedule: readonly SchedulePlacement[];
  dues: readonly DueRow[];
  timeZone: string | null;
  experiments: DoExperiments;
  selectedGoal: string | null;
  finishedCycles: ReadonlySet<string>;
  notes: ReviewPlanNotes;
  bus: IntentBus;
  actions: ViewActions | null;
}>();

const emit = defineEmits<{
  "update:selectedGoal": [goal: string | null];
}>();

const panel = ref<HTMLElement | null>(null);
const viewportHeightPx = ref(readLayoutViewportHeight());
const expandedBandKeys = ref(new Set<string>());
const menuGoal = ref<string | null>(null);
const depthOpen = ref(false);
const neighborBack = ref<string[]>([]);
let viewportResizeTimer: ReturnType<typeof setTimeout> | undefined;
let stopJump: (() => void) | null = null;
let clockTimer: ReturnType<typeof setInterval> | undefined;
const nowMs = ref(Date.now());

const layout = computed(() => {
  if (props.timeZone === null || props.goals.size === 0) return null;
  return layoutDo({
    goals: props.goals,
    blocks: props.blocks,
    parents: props.parents,
    tracks: props.tracks,
    schedule: props.schedule,
    dues: props.dues,
    nowMs: nowMs.value,
    timeZone: props.timeZone,
    viewportHeightPx: viewportHeightPx.value,
    rowHeightPx: ROW_HEIGHT_PX,
    shortPastCount: SHORT_PAST_COUNT,
    experiments: props.experiments,
    expandedBandKeys: expandedBandKeys.value,
  });
});

const ubCycles = computed((): readonly ReviewableCycle[] =>
  reviewableCycles({
    tracks: props.tracks,
    schedule: props.schedule,
    goals: props.goals,
    nowMs: nowMs.value,
    finishedCycles: props.finishedCycles,
  }),
);

const ubOverdue = computed((): readonly DoPlacement[] => {
  if (layout.value === null) return [];
  return overduePlacements(layout.value);
});

const showUb = computed(
  () => ubCycles.value.length > 0 || ubOverdue.value.length > 0,
);

const remarkCycles = computed((): readonly { readonly cycle: string }[] => {
  const current = findCurrentCycles(props.tracks, Date.now());
  const seen = new Set(current.map((row) => row.cycle));
  const ended = ubCycles.value.filter((row) => !seen.has(row.cycle));
  return [
    ...current.map((row) => ({ cycle: row.cycle })),
    ...ended.map((row) => ({ cycle: row.cycle })),
  ];
});

const bandLayout = computed(() => {
  if (layout.value === null) return null;
  return layoutFocusBands(layout.value);
});

const pastBands = computed(
  () =>
    bandLayout.value?.bands.filter((band) => band.band.kind === "past") ?? [],
);
const futureBands = computed(
  () =>
    bandLayout.value?.bands.filter((band) => band.band.kind !== "past") ?? [],
);

const emptyFocus = computed(
  (): { readonly title: string; readonly body: string; readonly cta: string } => {
    if (props.tracks.length === 0) {
      return {
        title: "Nothing scheduled for today yet",
        body: "Start by adding a track and your first cycle on Plan — Focus will light up automatically.",
        cta: "Add your first track on Plan",
      };
    }
    if (boardHasNoCycles(props.tracks)) {
      return {
        title: "Nothing scheduled for today yet",
        body: "Add a cycle on Plan so Focus can show what is scheduled.",
        cta: "Add a cycle on Plan",
      };
    }
    if (props.goals.size === 0) {
      return {
        title: "Nothing scheduled for today yet",
        body: "Add your first goal on Plan — Focus will show it here.",
        cta: "Add your first goal on Plan",
      };
    }
    return {
      title: "Nothing to act on right now.",
      body: "Open Plan to add or schedule a goal.",
      cta: "Go to Plan",
    };
  },
);

function onEmptyFocusCta(): void {
  props.bus.publish({ kind: "setFocus", open: false });
}

watch(
  () => props.open,
  (open) => {
    if (!open) {
      depthOpen.value = false;
      menuGoal.value = null;
      stopClock();
      return;
    }
    startClock();
    void scrollToAnchor();
  },
);

watch(
  () => props.selectedGoal,
  (goal) => {
    if (goal === null) depthOpen.value = false;
  },
);

watch(showUb, () => {
  if (props.open) void scrollToAnchor();
});

onMounted(() => {
  window.addEventListener("resize", scheduleViewportSync);
  window.visualViewport?.addEventListener("resize", scheduleViewportSync);
  stopJump = props.bus.subscribe({
    kind: "jumpToNow",
    listener: () => {
      if (!props.open) return;
      void scrollToAnchor();
    },
  });
  if (props.open) {
    startClock();
    void scrollToAnchor();
  }
});

onUnmounted(() => {
  window.removeEventListener("resize", scheduleViewportSync);
  window.visualViewport?.removeEventListener("resize", scheduleViewportSync);
  if (viewportResizeTimer !== undefined) clearTimeout(viewportResizeTimer);
  stopClock();
  stopJump?.();
});

function stopClock(): void {
  if (clockTimer !== undefined) {
    clearInterval(clockTimer);
    clockTimer = undefined;
  }
}

function startClock(): void {
  stopClock();
  nowMs.value = Date.now();
  clockTimer = setInterval(() => {
    nowMs.value = Date.now();
  }, CLOCK_TICK_MS);
}

function readLayoutViewportHeight(): number {
  if (CSS.supports("height", "100lvh")) {
    const probe = document.createElement("div");
    probe.style.cssText =
      "position:fixed;left:0;top:0;height:100lvh;width:0;overflow:hidden;visibility:hidden;pointer-events:none";
    document.documentElement.append(probe);
    const height = probe.offsetHeight;
    probe.remove();
    if (height > 0) return height;
  }
  return Math.max(window.innerHeight, document.documentElement.clientHeight);
}

function syncViewportHeight(): void {
  const next = readLayoutViewportHeight();
  if (Math.abs(next - viewportHeightPx.value) < VIEWPORT_RESIZE_SLACK_PX) {
    return;
  }
  viewportHeightPx.value = next;
}

function scheduleViewportSync(): void {
  if (viewportResizeTimer !== undefined) clearTimeout(viewportResizeTimer);
  viewportResizeTimer = setTimeout(() => {
    viewportResizeTimer = undefined;
    syncViewportHeight();
  }, VIEWPORT_RESIZE_DEBOUNCE_MS);
}

async function scrollToAnchor(): Promise<void> {
  await nextTick();
  const host = panel.value;
  if (host === null) return;
  const scroller = host.querySelector(".do");
  if (!(scroller instanceof HTMLElement)) return;
  const targetId = showUb.value ? "do-ub-anchor" : "do-now-anchor";
  const target = host.querySelector(`#${targetId}`);
  if (!(target instanceof HTMLElement)) return;
  const top =
    target.getBoundingClientRect().top -
    scroller.getBoundingClientRect().top +
    scroller.scrollTop;
  scroller.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
}

function bandHeading(band: DoBandId, currentCycleCount: number): string {
  if (band.kind === "past") return "Past";
  if (band.kind === "now") {
    return currentCycleCount === 0 ? "Now" : "Now · active cycles only";
  }
  if (band.kind === "next") return "Next";
  return "Later";
}

function recordOf(goalId: string): GoalRecord | undefined {
  return props.goals.get(goalId);
}

function blockedOf(goalId: string): boolean {
  return isGoalBlocked(goalId, props.blocks, props.goals);
}

function markersOf(placement: DoPlacement) {
  return focusMarkers({
    placement,
    blocked: blockedOf(placement.goal),
  });
}

function neighborsOf(goalId: string) {
  return focusNeighbors({
    goal: goalId,
    goals: props.goals,
    blocks: props.blocks,
    parents: props.parents,
  });
}

function expandBand(key: string): void {
  const next = new Set(expandedBandKeys.value);
  next.add(key);
  expandedBandKeys.value = next;
}

function selectGoal(goal: string): void {
  neighborBack.value = [];
  emit("update:selectedGoal", goal);
  menuGoal.value = null;
}

function openDepth(goal: string): void {
  selectGoal(goal);
  depthOpen.value = true;
}

function closeDepth(): void {
  depthOpen.value = false;
}

function onStateChange(goal: string, state: GoalState): void {
  if (props.actions === null || props.plan === null) return;
  props.actions.setGoalState(props.plan, goal, state);
}

function onPunt(goal: string): void {
  if (props.actions === null || props.plan === null) return;
  const record = props.goals.get(goal);
  if (record === undefined) return;
  const scheduled = props.schedule.find((row) => row.goal === goal);
  const fromCycle = scheduled === undefined ? null : scheduled.cycle;
  const cycle = nextCycleForPunt({
    tracks: props.tracks,
    nowMs: nowMs.value,
    fromCycle,
  });
  props.actions.puntGoal(props.plan, {
    cancelGoal: goal,
    deferredTitle: record.title,
    deferredDescription: record.description,
    cycle,
    due: null,
    link: null,
  });
  if (props.selectedGoal === goal) {
    emit("update:selectedGoal", null);
    depthOpen.value = false;
  }
}

function followNeighbor(goal: string): void {
  const current = props.selectedGoal;
  if (current !== null) {
    const next = [...neighborBack.value, current];
    if (next.length > NEIGHBOR_BACK_CAP) next.shift();
    neighborBack.value = next;
  }
  emit("update:selectedGoal", goal);
  depthOpen.value = false;
  menuGoal.value = null;
}

function neighborBackHop(): void {
  const stack = [...neighborBack.value];
  const previous = stack.pop();
  neighborBack.value = stack;
  if (previous === undefined) return;
  emit("update:selectedGoal", previous);
}

function cycleRowLabel(cycle: string): string {
  const zone = props.timeZone;
  if (zone === null) return "Cycle";
  return cyclePlaceLabel({
    tracks: props.tracks,
    cycle,
    timeZone: zone,
  });
}

function openReview(cycle: string): void {
  props.bus.publish({ kind: "openCycleReview", cycle });
}

function onAppendRemark(cycle: string, text: string): void {
  if (props.actions === null || props.plan === null) return;
  props.actions.appendCycleRemark(props.plan, cycle, {
    atMs: Date.now(),
    text,
  });
}

function setMenuGoal(goal: string | null): void {
  menuGoal.value = goal;
}

function dueTetherOf(placement: DoPlacement): string | null {
  const zone = props.timeZone;
  if (!placement.overdue || placement.dueMs === null || zone === null) {
    return null;
  }
  return dueTetherLabel({
    dueMs: placement.dueMs,
    nowMs: nowMs.value,
    timeZone: zone,
  });
}

const overdueRows = computed((): readonly {
  readonly placement: DoPlacement;
  readonly record: GoalRecord;
}[] => {
  const out: { placement: DoPlacement; record: GoalRecord }[] = [];
  for (const placement of ubOverdue.value) {
    const record = props.goals.get(placement.goal);
    if (record === undefined) continue;
    out.push({ placement, record });
  }
  return out;
});
</script>

<template>
  <aside
    ref="panel"
    class="focus-hud"
    id="focus-panel"
    aria-label="Focus"
  >
    <div class="do" id="goal-list" :data-goal-count="goals.size">
      <div
        v-if="layout === null && ubCycles.length === 0"
        class="focus-empty"
        id="goal-empty"
      >
        <h2 class="focus-empty-title">{{ emptyFocus.title }}</h2>
        <p class="empty">{{ emptyFocus.body }}</p>
        <button
          type="button"
          id="focus-empty-cta"
          class="primary-act"
          @click="onEmptyFocusCta"
        >
          {{ emptyFocus.cta }}
        </button>
      </div>

      <template v-else>
        <section v-if="showUb" class="do-band" data-band="ub">
          <p class="do-anchor visually-hidden" id="do-ub-anchor"></p>
          <h3 class="do-band-title">Unfinished Business</h3>
          <div class="do-rows">
            <FocusCycleRow
              v-for="entry in ubCycles"
              :key="entry.cycle"
              :entry="entry"
              :label="cycleRowLabel(entry.cycle)"
              @open-review="openReview(entry.cycle)"
            />
            <FocusGoalRow
              v-for="row in overdueRows"
              :key="row.placement.goal"
              :placement="row.placement"
              :record="row.record"
              :selected="selectedGoal === row.placement.goal"
              :blocked="blockedOf(row.placement.goal)"
              :markers="markersOf(row.placement)"
              :neighbors="neighborsOf(row.placement.goal)"
              :prominent-punt="true"
              :due-tether="dueTetherOf(row.placement)"
              :menu-open="menuGoal === row.placement.goal"
              @select="selectGoal(row.placement.goal)"
              @open-depth="openDepth(row.placement.goal)"
              @update:state="onStateChange(row.placement.goal, $event)"
              @punt="onPunt(row.placement.goal)"
              @update:menu-open="
                setMenuGoal($event ? row.placement.goal : null)
              "
              @follow-neighbor="followNeighbor"
            />
          </div>
        </section>

        <FocusBandSection
          v-for="bandView in pastBands"
          :key="bandKey(bandView.band)"
          :band-view="bandView"
          :heading="
            bandHeading(bandView.band, bandLayout?.currentCycles.length ?? 0)
          "
          :selected-goal="selectedGoal"
          :menu-goal="menuGoal"
          :record-of="recordOf"
          :blocked-of="blockedOf"
          :markers-of="markersOf"
          :neighbors-of="neighborsOf"
          :prominent-punt="false"
          @select="selectGoal"
          @open-depth="openDepth"
          @update:state="onStateChange"
          @punt="onPunt"
          @update:menu-goal="setMenuGoal"
          @follow-neighbor="followNeighbor"
          @expand="expandBand"
        />

        <p class="do-anchor" id="do-now-anchor">Now</p>

        <FocusBandSection
          v-for="bandView in futureBands"
          :key="bandKey(bandView.band)"
          :band-view="bandView"
          :heading="
            bandHeading(bandView.band, bandLayout?.currentCycles.length ?? 0)
          "
          :selected-goal="selectedGoal"
          :menu-goal="menuGoal"
          :record-of="recordOf"
          :blocked-of="blockedOf"
          :markers-of="markersOf"
          :neighbors-of="neighborsOf"
          :prominent-punt="false"
          @select="selectGoal"
          @open-depth="openDepth"
          @update:state="onStateChange"
          @punt="onPunt"
          @update:menu-goal="setMenuGoal"
          @follow-neighbor="followNeighbor"
          @expand="expandBand"
        />

        <section
          v-if="remarkCycles.length > 0"
          class="do-band focus-cycle-remarks"
          data-band="remarks"
        >
          <h3 class="do-band-title">Cycle remarks</h3>
          <FocusCycleRemark
            v-for="entry in remarkCycles"
            :key="entry.cycle"
            :cycle="entry.cycle"
            :label="cycleRowLabel(entry.cycle)"
            :notes="notes"
            :time-zone="timeZone"
            @append-remark="onAppendRemark"
          />
        </section>
      </template>
    </div>

    <p v-if="neighborBack.length > 0" class="focus-neighbor-back">
      <button type="button" class="ghost" @click="neighborBackHop">
        Back
      </button>
    </p>

    <FocusDepthDialog
      v-if="depthOpen && plan !== null && selectedGoal !== null"
      :plan="plan"
      :goal-id="selectedGoal"
      :goals="goals"
      :notes="notes"
      :actions="actions"
      @close="closeDepth"
    />
  </aside>
</template>
