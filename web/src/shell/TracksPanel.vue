<script setup lang="ts">
import { computed, reactive, ref, watch } from "vue";
import { PLAN_ACCENT_IDS, planAccentId } from "../design/plan-accent.ts";
import { PLAN_ACCENTS, type PlanAccentId } from "../design/tokens.ts";
import WtModalShell from "../design/ui/WtModalShell.vue";
import {
  cycleIntervalMs,
  sameIntervalMinutes,
  trackOverlapsInterval,
} from "../domain/cycle-geometry.ts";
import { resolveInstantMs } from "../domain/datetime.ts";
import type { WireTrackRow } from "../domain/tracks.ts";
import {
  browserPlanAccentStorage,
  savePlanAccent,
} from "../persist/plan-accent.ts";
import type { ViewActions } from "../ui/contract.ts";
import {
  endpointDraftsFromInterval,
  intervalFromEndpointText,
  intervalKeepingStoredEndpoints,
} from "../ui/cycle-endpoints.ts";
import { cycleSpanLabel, trackHeading } from "../ui/labels.ts";
import ConfirmDeleteModal from "./ConfirmDeleteModal.vue";

const props = defineProps<{
  plan: string;
  planName: string;
  timeZone: string;
  tracks: readonly WireTrackRow[];
  actions: ViewActions | null;
  planAccent: PlanAccentId | null;
}>();

const emit = defineEmits<{
  close: [];
  accentChanged: [accent: PlanAccentId];
}>();

type IntervalDraft = {
  start: string;
  end: string;
};

const title = ref(props.planName);
const intervalDrafts = reactive<Record<string, IntervalDraft>>({});
const intervalErrors = reactive<Record<string, string>>({});
const moveTargets = reactive<Record<string, string>>({});
const confirmTrack = ref<string | null>(null);

const trackOptions = computed(() =>
  props.tracks.map((row, index) => {
    const empty = row.cycles.length === 0;
    const label = trackHeading({ track: row, timeZone: props.timeZone });
    return {
      id: row.track,
      label,
      actionName: empty ? "empty track" : label,
      optionLabel: empty ? "Empty track" : label,
      index,
      empty,
    };
  }),
);
const singleTrack = computed(() => props.tracks.length < 2);
const selectedAccent = computed(() =>
  planAccentId(props.plan, props.planAccent),
);
const confirmSummary = computed(() => {
  const track = confirmTrack.value;
  if (track === null) return "";
  const row = props.tracks.find((item) => item.track === track);
  if (row === undefined) return "Removes this track from the plan.";
  return `Removes 1 track, ${String(row.cycles.length)} cycles, and the cycles' schedule links in this plan.`;
});

watch(
  () => props.planName,
  (name) => {
    title.value = name;
  },
);

watch(
  () => props.tracks,
  (rows) => {
    for (const track of rows) {
      for (const cycle of track.cycles) {
        if (intervalDrafts[cycle.cycle] === undefined) {
          const drafts = endpointDraftsFromInterval(
            cycle.interval,
            props.timeZone,
          );
          intervalDrafts[cycle.cycle] = {
            start: drafts === null ? "" : drafts.start,
            end: drafts === null ? "" : drafts.end,
          };
        }
        if (moveTargets[cycle.cycle] === undefined) {
          moveTargets[cycle.cycle] = track.track;
        }
      }
    }
  },
  { immediate: true, deep: true },
);

function onTitleInput(event: Event): void {
  const target = event.target;
  if (!(target instanceof HTMLInputElement)) return;
  title.value = target.value;
}

function persistTitle(): void {
  const next = title.value.trim();
  if (next.length === 0 || next === props.planName) {
    title.value = props.planName;
    return;
  }
  props.actions?.renamePlan(props.plan, next);
}

function chooseAccent(accent: (typeof PLAN_ACCENT_IDS)[number]): void {
  savePlanAccent(props.plan, accent, browserPlanAccentStorage());
  emit("accentChanged", accent);
}

function accentLabel(accent: (typeof PLAN_ACCENT_IDS)[number]): string {
  return PLAN_ACCENTS[accent].label;
}

function accentBackground(accent: (typeof PLAN_ACCENT_IDS)[number]): string {
  return `var(--wt-plan-${accent}-solid)`;
}

function onAddTrack(): void {
  props.actions?.addTrack(props.plan);
}

function requestRemoveTrack(track: string): void {
  const row = props.tracks.find((item) => item.track === track);
  if (row === undefined) return;
  if (row.cycles.length === 0) {
    props.actions?.removeTrack(props.plan, track);
    return;
  }
  confirmTrack.value = track;
}

function confirmRemoveTrack(): void {
  const track = confirmTrack.value;
  confirmTrack.value = null;
  if (track === null) return;
  props.actions?.removeTrack(props.plan, track);
}

function onMoveTrack(track: string, index: number): void {
  props.actions?.moveTrack(props.plan, track, index);
}

function onAddCycle(track: string): void {
  props.actions?.addCycle(props.plan, track, props.timeZone);
}

function onRemoveCycle(cycle: string): void {
  props.actions?.removeCycle(props.plan, cycle);
  delete intervalDrafts[cycle];
  delete moveTargets[cycle];
}

function persistInterval(cycle: string): void {
  const draft = intervalDrafts[cycle];
  if (draft === undefined) return;
  const currentRow = props.tracks
    .flatMap((row) => row.cycles)
    .find((item) => item.cycle === cycle);
  const interval =
    currentRow === undefined
      ? intervalFromEndpointText({
          startText: draft.start,
          endText: draft.end,
          timeZone: props.timeZone,
        })
      : intervalKeepingStoredEndpoints({
          startText: draft.start,
          endText: draft.end,
          timeZone: props.timeZone,
          current: currentRow.interval,
        });
  if (interval === null) {
    intervalErrors[cycle] = "Use dates like 15 Dec 2026 · 09:00.";
    return;
  }
  const trackRow = props.tracks.find((row) =>
    row.cycles.some((item) => item.cycle === cycle),
  );
  if (trackRow === undefined) return;
  const span = cycleIntervalMs(interval);
  if (span === null) {
    intervalErrors[cycle] = "Use dates like 15 Dec 2026 · 09:00.";
    return;
  }
  if (
    trackOverlapsInterval({
      track: trackRow,
      interval: span,
      ignoreCycle: cycle,
    })
  ) {
    intervalErrors[cycle] = "Those dates overlap another cycle on this track.";
    return;
  }
  const current = trackRow.cycles.find((item) => item.cycle === cycle);
  if (
    current !== undefined &&
    sameIntervalMinutes(current.interval, interval)
  ) {
    intervalErrors[cycle] = "";
    return;
  }
  intervalErrors[cycle] = "";
  props.actions?.setCycleInterval(props.plan, cycle, interval);
}

function onMoveCycle(cycle: string): void {
  const track = moveTargets[cycle];
  if (track === undefined || track.length === 0) return;
  props.actions?.moveCycle(props.plan, cycle, track);
}

function cycleLabel(cycleId: string): string {
  for (const track of props.tracks) {
    for (const cycle of track.cycles) {
      if (cycle.cycle !== cycleId) continue;
      return cycleSpanLabel({
        startMs: resolveInstantMs(cycle.interval.startTime),
        endMs: resolveInstantMs(cycle.interval.endTime),
        timeZone: props.timeZone,
      });
    }
  }
  return "Cycle";
}

function draftFor(cycle: string): IntervalDraft {
  const existing = intervalDrafts[cycle];
  if (existing !== undefined) return existing;
  const blank = { start: "", end: "" };
  intervalDrafts[cycle] = blank;
  return blank;
}

function onStartInput(cycle: string, event: Event): void {
  const target = event.target;
  if (!(target instanceof HTMLInputElement)) return;
  draftFor(cycle).start = target.value;
}

function onEndInput(cycle: string, event: Event): void {
  const target = event.target;
  if (!(target instanceof HTMLInputElement)) return;
  draftFor(cycle).end = target.value;
}

function onMoveTargetChange(cycle: string, event: Event): void {
  const target = event.target;
  if (!(target instanceof HTMLSelectElement)) return;
  moveTargets[cycle] = target.value;
}
</script>

<template>
  <WtModalShell
    :title="planName"
    :removable="false"
    dialog-id="tracks-panel"
    @close="emit('close')"
  >
    <label class="wt-stack">
      Plan title
      <input
        class="wt-field"
        :value="title"
        aria-label="Plan title"
        @input="onTitleInput"
        @blur="persistTitle"
      />
    </label>
    <div class="wt-stack">
      Accent color
      <div class="wt-accent-row">
        <button
          v-for="accent in PLAN_ACCENT_IDS"
          :key="accent"
          type="button"
          class="wt-accent"
          :aria-pressed="selectedAccent === accent"
          :style="{ background: accentBackground(accent) }"
          :aria-label="accentLabel(accent)"
          @click="chooseAccent(accent)"
        />
      </div>
    </div>
    <button
      type="button"
      class="wt-btn"
      data-kind="primary"
      id="tracks-add-track"
      @click="onAddTrack"
    >
      Add track
    </button>
    <p v-if="tracks.length === 0">No tracks yet.</p>
    <ul class="wt-track-list" id="tracks-list">
      <li
        v-for="(option, trackIndex) in trackOptions"
        :key="option.id"
        class="tracks-row"
        :data-track="option.id"
      >
        <div class="tracks-row-head">
          <p class="tracks-row-label">{{ option.label }}</p>
          <div class="tracks-row-acts">
            <button
              type="button"
              class="ghost"
              :disabled="trackIndex === 0"
              :aria-label="`Move ${option.actionName} earlier`"
              @click="onMoveTrack(option.id, trackIndex - 1)"
            >
              Earlier
            </button>
            <button
              type="button"
              class="ghost"
              :disabled="trackIndex >= tracks.length - 1"
              :aria-label="`Move ${option.actionName} later`"
              @click="onMoveTrack(option.id, trackIndex + 1)"
            >
              Later
            </button>
            <button
              type="button"
              class="ghost"
              :aria-label="`Remove ${option.actionName}`"
              @click="requestRemoveTrack(option.id)"
            >
              Remove
            </button>
          </div>
        </div>
        <ul class="cycles-list">
          <li
            v-for="cycle in tracks[trackIndex]?.cycles ?? []"
            :key="cycle.cycle"
            class="cycle-row"
            :data-cycle="cycle.cycle"
          >
            <p class="cycle-row-label">{{ cycleLabel(cycle.cycle) }}</p>
            <div class="cycle-interval">
              <label
                >Start
                <input
                  :value="draftFor(cycle.cycle).start"
                  :aria-label="`Cycle start ${cycleLabel(cycle.cycle)}`"
                  @input="onStartInput(cycle.cycle, $event)"
                  @blur="persistInterval(cycle.cycle)"
              /></label>
              <label
                >End
                <input
                  :value="draftFor(cycle.cycle).end"
                  :aria-label="`Cycle end ${cycleLabel(cycle.cycle)}`"
                  @input="onEndInput(cycle.cycle, $event)"
                  @blur="persistInterval(cycle.cycle)"
              /></label>
            </div>
            <p
              v-if="(intervalErrors[cycle.cycle] ?? '').length > 0"
              class="cycle-endpoint-error"
              role="alert"
            >
              {{ intervalErrors[cycle.cycle] }}
            </p>
            <div class="cycle-move">
              <template v-if="!singleTrack">
                <label
                  >Move to
                  <select
                    :value="moveTargets[cycle.cycle] ?? option.id"
                    @change="onMoveTargetChange(cycle.cycle, $event)"
                  >
                    <option
                      v-for="target in trackOptions"
                      :key="target.id"
                      :value="target.id"
                    >
                      {{ target.optionLabel }}
                    </option>
                  </select>
                </label>
                <button
                  type="button"
                  class="ghost"
                  :disabled="(moveTargets[cycle.cycle] ?? option.id) === option.id"
                  @click="onMoveCycle(cycle.cycle)"
                >
                  Move cycle
                </button>
              </template>
              <button
                type="button"
                class="ghost"
                @click="onRemoveCycle(cycle.cycle)"
              >
                Remove cycle
              </button>
            </div>
          </li>
        </ul>
        <button
          type="button"
          class="ghost"
          :data-add-cycle-for="option.id"
          @click="onAddCycle(option.id)"
        >
          Add cycle
        </button>
      </li>
    </ul>
  </WtModalShell>
  <ConfirmDeleteModal
    v-if="confirmTrack !== null"
    title="Delete track?"
    :summary="confirmSummary"
    confirm-label="Delete track"
    @cancel="confirmTrack = null"
    @confirm="confirmRemoveTrack"
  />
</template>
