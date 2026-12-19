<script setup lang="ts">
import {
  computed,
  onBeforeUnmount,
  onMounted,
  reactive,
  useTemplateRef,
  watch,
} from "vue";
import {
  cycleIntervalMs,
  trackOverlapsInterval,
} from "../domain/cycle-geometry.ts";
import { resolveInstantMs } from "../domain/datetime.ts";
import type { WireTrackRow } from "../domain/tracks.ts";
import type { ViewActions } from "../ui/contract.ts";
import {
  endpointDraftsFromInterval,
  intervalFromEndpointText,
} from "../ui/cycle-endpoints.ts";
import { cycleSpanLabel, trackHeading } from "../ui/labels.ts";
import {
  focusFirst,
  rememberFocus,
  restoreFocus,
  trapTabKey,
} from "../ui/overlay-a11y.ts";

const props = defineProps<{
  plan: string;
  timeZone: string;
  tracks: readonly WireTrackRow[];
  actions: ViewActions | null;
}>();

const emit = defineEmits<{
  close: [];
}>();

type IntervalDraft = {
  start: string;
  end: string;
};

const intervalDrafts = reactive<Record<string, IntervalDraft>>({});
const intervalErrors = reactive<Record<string, string>>({});
const moveTargets = reactive<Record<string, string>>({});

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

const panelRoot = useTemplateRef<HTMLElement>("panelRoot");
const previousFocus = rememberFocus();

function onPanelKey(event: KeyboardEvent): void {
  const root = panelRoot.value;
  if (root !== null) trapTabKey(event, root);
  if (event.key !== "Escape") return;
  event.preventDefault();
  emit("close");
}

onMounted(() => {
  const root = panelRoot.value;
  if (root !== null) focusFirst(root);
});

onBeforeUnmount(() => {
  restoreFocus(previousFocus);
});

function onAddTrack(): void {
  props.actions?.addTrack(props.plan);
}

function onRemoveTrack(track: string): void {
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

function onApplyInterval(cycle: string): void {
  const draft = intervalDrafts[cycle];
  if (draft === undefined) return;
  const interval = intervalFromEndpointText({
    startText: draft.start,
    endText: draft.end,
    timeZone: props.timeZone,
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
  <section
    ref="panelRoot"
    class="tracks-hud"
    id="tracks-panel"
    role="dialog"
    aria-modal="true"
    aria-labelledby="tracks-title"
    @keydown="onPanelKey"
  >
    <header class="tracks-hud-header">
      <h2 id="tracks-title">Tracks</h2>
      <button
        type="button"
        class="ghost"
        id="tracks-close"
        @click="emit('close')"
      >
        Close
      </button>
    </header>
    <p class="tracks-hud-copy">
      Add and edit tracks and cycles for this plan. Empty tracks can be removed.
    </p>
    <button
      type="button"
      class="primary-act"
      id="tracks-add-track"
      @click="onAddTrack"
    >
      Add track
    </button>

    <p v-if="tracks.length === 0" class="tracks-empty">No tracks yet.</p>

    <ul class="tracks-list" id="tracks-list">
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
              ↑
            </button>
            <button
              type="button"
              class="ghost"
              :disabled="trackIndex >= tracks.length - 1"
              :aria-label="`Move ${option.actionName} later`"
              @click="onMoveTrack(option.id, trackIndex + 1)"
            >
              ↓
            </button>
            <button
              type="button"
              class="ghost"
              :disabled="!option.empty"
              :aria-label="`Remove ${option.actionName}`"
              @click="onRemoveTrack(option.id)"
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
              /></label>
              <label
                >End
                <input
                  :value="draftFor(cycle.cycle).end"
                  :aria-label="`Cycle end ${cycleLabel(cycle.cycle)}`"
                  @input="onEndInput(cycle.cycle, $event)"
              /></label>
              <button
                type="button"
                class="ghost"
                @click="onApplyInterval(cycle.cycle)"
              >
                Apply interval
              </button>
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
  </section>
</template>
