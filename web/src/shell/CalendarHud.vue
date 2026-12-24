<script setup lang="ts">
import { computed } from "vue";
import {
  planAccentOverride,
  planAccentSolidVar,
} from "../design/plan-accent.ts";
import type { PlanAccentId } from "../design/tokens.ts";
import WtNowHud from "../design/ui/WtNowHud.vue";
import WtTrackHeaders, {
  type TrackHeader,
} from "../design/ui/WtTrackHeaders.vue";
import type { WireTrackRow } from "../domain/tracks.ts";
import type { IntentBus } from "../intent/bus.ts";
import {
  formatNowClock,
  formatTrackScaleLabel,
  trackHeading,
} from "../ui/labels.ts";
import type { BoardColumnRect } from "./PlanBoardLeaf.vue";

const props = defineProps<{
  columns: readonly BoardColumnRect[];
  tracks: readonly WireTrackRow[];
  timeZone: string | null;
  planId: string | null;
  planAccents: ReadonlyMap<string, PlanAccentId>;
  nowOffscreen: boolean;
  nowDirection: "up" | "down";
  nowMs: number;
  bus: IntentBus;
}>();

const headers = computed((): readonly TrackHeader[] => {
  const zone = props.timeZone;
  const plan = props.planId;
  if (zone === null || plan === null) return [];
  const accent = planAccentSolidVar(
    plan,
    planAccentOverride(plan, props.planAccents),
  );
  const byTrack = new Map(props.tracks.map((row) => [row.track, row]));
  return props.columns.map((column) => {
    const track = byTrack.get(column.track);
    const label =
      track === undefined
        ? column.track
        : trackHeading({ track, timeZone: zone });
    const scale =
      track === undefined
        ? ""
        : formatTrackScaleLabel(column.rhythmMs);
    return {
      track: column.track,
      label,
      scale,
      x: column.x,
      width: column.width,
      visible: column.visible,
      accent,
    };
  });
});

const nowLabel = computed(() => {
  const zone = props.timeZone;
  if (zone === null) return "Now";
  return formatNowClock({ instantMs: props.nowMs, timeZone: zone });
});

function jumpToNow(): void {
  props.bus.publish({ kind: "jumpToNow" });
}
</script>

<template>
  <WtTrackHeaders :headers="headers" />
  <WtNowHud
    :visible="nowOffscreen"
    :direction="nowDirection"
    :label="nowLabel"
    @jump="jumpToNow"
  />
</template>
