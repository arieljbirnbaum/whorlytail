<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from "vue";
import type { DependencyEdge } from "../domain/dependencies.ts";
import { type DoExperiments, type DoPlacement, layoutDo } from "../domain/do.ts";
import {
  focusMarkers,
  focusNeighbors,
  isGoalBlocked,
  layoutFocusLanes,
  nextCycleForPunt,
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
import FocusCycleRow from "./FocusCycleRow.vue";
import FocusDepthDialog from "./FocusDepthDialog.vue";
import FocusGoalRow from "./FocusGoalRow.vue";

const CLOCK_TICK_MS = 30_000;
const ROW_HEIGHT_PX = 72;
const SHORT_PAST_COUNT = 5;
const NEIGHBOR_BACK_CAP = 32;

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
  empty: [empty: boolean];
}>();

const panel = ref<HTMLElement | null>(null);
const menuGoal = ref<string | null>(null);
const depthOpen = ref(false);
const neighborBack = ref<string[]>([]);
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
    viewportHeightPx: 900,
    rowHeightPx: ROW_HEIGHT_PX,
    shortPastCount: SHORT_PAST_COUNT,
    experiments: props.experiments,
    expandedBandKeys: new Set<string>(),
  });
});

const unfinishedCycles = computed((): readonly ReviewableCycle[] =>
  reviewableCycles({
    tracks: props.tracks,
    schedule: props.schedule,
    goals: props.goals,
    nowMs: nowMs.value,
    finishedCycles: props.finishedCycles,
  }),
);

const lanes = computed(() => {
  if (layout.value === null) {
    return layoutFocusLanes({
      layout: { currentCycles: [], bands: [] },
      unfinishedCycles: unfinishedCycles.value,
    });
  }
  return layoutFocusLanes({
    layout: layout.value,
    unfinishedCycles: unfinishedCycles.value,
  });
});

watch(
  () => lanes.value.empty,
  (empty) => {
    emit("empty", empty);
  },
  { immediate: true },
);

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

onMounted(() => {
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

async function scrollToAnchor(): Promise<void> {
  await nextTick();
  const host = panel.value;
  if (host === null) return;
  const scroller = host.querySelector(".wt-focus");
  if (!(scroller instanceof HTMLElement)) return;
  const unfinished = host.querySelector('[data-band="unfinished"]');
  const now = host.querySelector("#do-now-anchor");
  const next = host.querySelector('[data-band="next"]');
  const later = host.querySelector('[data-band="later"]');
  const target =
    unfinished instanceof HTMLElement
      ? unfinished
      : now instanceof HTMLElement
        ? now
        : next instanceof HTMLElement
          ? next
          : later instanceof HTMLElement
            ? later
            : null;
  if (target === null) return;
  const top =
    target.getBoundingClientRect().top -
    scroller.getBoundingClientRect().top +
    scroller.scrollTop;
  scroller.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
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

function rowsOf(
  placements: readonly DoPlacement[],
): readonly { readonly placement: DoPlacement; readonly record: GoalRecord }[] {
  const out: { placement: DoPlacement; record: GoalRecord }[] = [];
  for (const placement of placements) {
    const record = recordOf(placement.goal);
    if (record === undefined) continue;
    out.push({ placement, record });
  }
  return out;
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

function reviewCycle(): void {
  const first = unfinishedCycles.value[0];
  if (first === undefined) return;
  openReview(first.cycle);
}

const finishedRows = computed(() => rowsOf(lanes.value.finished));
const unfinishedRows = computed(() => rowsOf(lanes.value.unfinished));
const nowRows = computed(() => rowsOf(lanes.value.now));
const nextRows = computed(() => rowsOf(lanes.value.next));
const laterRows = computed(() => rowsOf(lanes.value.later));
</script>

<template>
  <aside
    ref="panel"
    class="focus-hud"
    id="focus-panel"
    aria-label="Focus"
  >
    <div
      class="wt-focus"
      id="goal-list"
      :data-goal-count="goals.size"
    >
      <div
        v-if="lanes.empty"
        class="wt-empty-focus"
        id="goal-empty"
      >
        <strong>Nothing scheduled right now</strong>
        <p>Your active cycles are clear.</p>
      </div>

      <template v-else>
        <section
          v-if="finishedRows.length > 0"
          class="wt-band"
          data-band="finished"
        >
          <h2 class="wt-band-label">Finished</h2>
          <FocusGoalRow
            v-for="row in finishedRows"
            :key="row.placement.goal"
            :placement="row.placement"
            :record="row.record"
            :selected="selectedGoal === row.placement.goal"
            :blocked="blockedOf(row.placement.goal)"
            :markers="markersOf(row.placement)"
            :neighbors="neighborsOf(row.placement.goal)"
            :prominent-punt="false"
            :due-tether="null"
            :menu-open="menuGoal === row.placement.goal"
            lane="finished"
            @select="selectGoal(row.placement.goal)"
            @open-depth="openDepth(row.placement.goal)"
            @update:state="onStateChange(row.placement.goal, $event)"
            @punt="onPunt(row.placement.goal)"
            @update:menu-open="
              setMenuGoal($event ? row.placement.goal : null)
            "
            @follow-neighbor="followNeighbor"
          />
        </section>

        <section
          v-if="unfinishedRows.length > 0 || unfinishedCycles.length > 0"
          class="wt-band"
          data-band="unfinished"
        >
          <h2 class="wt-band-label">
            Unfinished
            <button
              v-if="unfinishedCycles.length > 0"
              type="button"
              class="wt-review-link"
              @click="reviewCycle"
            >
              Review cycle
            </button>
          </h2>
          <FocusCycleRow
            v-for="entry in unfinishedCycles"
            :key="entry.cycle"
            :entry="entry"
            :label="cycleRowLabel(entry.cycle)"
            @open-review="openReview(entry.cycle)"
          />
          <FocusGoalRow
            v-for="row in unfinishedRows"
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
            lane="unfinished"
            @select="selectGoal(row.placement.goal)"
            @open-depth="openDepth(row.placement.goal)"
            @update:state="onStateChange(row.placement.goal, $event)"
            @punt="onPunt(row.placement.goal)"
            @update:menu-open="
              setMenuGoal($event ? row.placement.goal : null)
            "
            @follow-neighbor="followNeighbor"
          />
        </section>

        <section class="wt-band" data-band="now">
          <p class="do-anchor visually-hidden" id="do-now-anchor"></p>
          <h2 class="wt-band-label">Now</h2>
          <FocusGoalRow
            v-for="row in nowRows"
            :key="row.placement.goal"
            :placement="row.placement"
            :record="row.record"
            :selected="selectedGoal === row.placement.goal"
            :blocked="blockedOf(row.placement.goal)"
            :markers="markersOf(row.placement)"
            :neighbors="neighborsOf(row.placement.goal)"
            :prominent-punt="false"
            :due-tether="null"
            :menu-open="menuGoal === row.placement.goal"
            lane="now"
            @select="selectGoal(row.placement.goal)"
            @open-depth="openDepth(row.placement.goal)"
            @update:state="onStateChange(row.placement.goal, $event)"
            @punt="onPunt(row.placement.goal)"
            @update:menu-open="
              setMenuGoal($event ? row.placement.goal : null)
            "
            @follow-neighbor="followNeighbor"
          />
        </section>

        <section class="wt-band" data-band="next">
          <h2 class="wt-band-label">Next</h2>
          <FocusGoalRow
            v-for="row in nextRows"
            :key="row.placement.goal"
            :placement="row.placement"
            :record="row.record"
            :selected="selectedGoal === row.placement.goal"
            :blocked="blockedOf(row.placement.goal)"
            :markers="markersOf(row.placement)"
            :neighbors="neighborsOf(row.placement.goal)"
            :prominent-punt="false"
            :due-tether="null"
            :menu-open="menuGoal === row.placement.goal"
            lane="next"
            @select="selectGoal(row.placement.goal)"
            @open-depth="openDepth(row.placement.goal)"
            @update:state="onStateChange(row.placement.goal, $event)"
            @punt="onPunt(row.placement.goal)"
            @update:menu-open="
              setMenuGoal($event ? row.placement.goal : null)
            "
            @follow-neighbor="followNeighbor"
          />
        </section>

        <section
          v-if="laterRows.length > 0"
          class="wt-band"
          data-band="later"
        >
          <h2 class="wt-band-label">Later</h2>
          <FocusGoalRow
            v-for="row in laterRows"
            :key="row.placement.goal"
            :placement="row.placement"
            :record="row.record"
            :selected="selectedGoal === row.placement.goal"
            :blocked="blockedOf(row.placement.goal)"
            :markers="markersOf(row.placement)"
            :neighbors="neighborsOf(row.placement.goal)"
            :prominent-punt="false"
            :due-tether="null"
            :menu-open="menuGoal === row.placement.goal"
            lane="later"
            @select="selectGoal(row.placement.goal)"
            @open-depth="openDepth(row.placement.goal)"
            @update:state="onStateChange(row.placement.goal, $event)"
            @punt="onPunt(row.placement.goal)"
            @update:menu-open="
              setMenuGoal($event ? row.placement.goal : null)
            "
            @follow-neighbor="followNeighbor"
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
