<script setup lang="ts">
import { computed, reactive, watch } from "vue";
import { resolveInstantMs } from "../domain/datetime.ts";
import type { CycleInterval, WireTrackRow } from "../domain/tracks.ts";
import type { ViewActions } from "../ui/contract.ts";
import { cycleSpanLabel, trackHeading } from "../ui/labels.ts";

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
          intervalDrafts[cycle.cycle] = {
            start: toDatetimeLocalValue(
              resolveInstantMs(cycle.interval.startTime),
              props.timeZone,
            ),
            end: toDatetimeLocalValue(
              resolveInstantMs(cycle.interval.endTime),
              props.timeZone,
            ),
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
  const interval = intervalFromLocal(draft.start, draft.end, props.timeZone);
  if (interval === null) return;
  props.actions?.setCycleInterval(props.plan, cycle, interval);
}

function onMoveCycle(cycle: string): void {
  const track = moveTargets[cycle];
  if (track === undefined || track.length === 0) return;
  props.actions?.moveCycle(props.plan, cycle, track);
}

function intervalFromLocal(
  startLocal: string,
  endLocal: string,
  timeZone: string,
): CycleInterval | null {
  const startTime = wallFromLocal(startLocal, timeZone);
  const endTime = wallFromLocal(endLocal, timeZone);
  if (startTime === null || endTime === null) return null;
  return { startTime, endTime };
}

function wallFromLocal(localValue: string, timeZone: string) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(localValue)) return null;
  return {
    wall: {
      local: `${localValue}:00`,
      timeZone,
    },
  };
}

function toDatetimeLocalValue(
  ms: number | null,
  timeZone: string,
): string {
  if (ms === null) return "";
  try {
    const formatter = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    const parts = formatter.formatToParts(new Date(ms));
    const year = parts.find((part) => part.type === "year")?.value;
    const month = parts.find((part) => part.type === "month")?.value;
    const day = parts.find((part) => part.type === "day")?.value;
    const hour = parts.find((part) => part.type === "hour")?.value;
    const minute = parts.find((part) => part.type === "minute")?.value;
    if (
      year === undefined ||
      month === undefined ||
      day === undefined ||
      hour === undefined ||
      minute === undefined
    )
      return "";
    return `${year}-${month}-${day}T${hour}:${minute}`;
  } catch {
    return "";
  }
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
    class="tracks-hud"
    id="tracks-panel"
    aria-labelledby="tracks-title"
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
                  type="datetime-local"
                  :value="draftFor(cycle.cycle).start"
                  @input="onStartInput(cycle.cycle, $event)"
              /></label>
              <label
                >End
                <input
                  type="datetime-local"
                  :value="draftFor(cycle.cycle).end"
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
