import assert from "node:assert/strict";
import { test } from "node:test";
import { resolveInstantMs } from "../../src/domain/datetime.ts";
import type { WireTrackRow } from "../../src/domain/tracks.ts";
import {
  cyclePreview,
  dropGoalIntent,
  instantOnTrack,
} from "../../src/scene/board-gestures.ts";
import type { BoardPaintInput } from "../../src/scene/board-paint-helpers.ts";
import { layoutCalendarHits } from "../../src/scene/calendar-hits.ts";
import {
  defaultCalendarCamera,
  layoutCalendarTracks,
  TRACK_COMPRESSED_MIN_WIDTH_PX,
  TRACK_MIN_WIDTH_PX,
} from "../../src/scene/projection.ts";

const zone = "Europe/Berlin";

function wall(local: string) {
  return { wall: { local, timeZone: zone } };
}

const tracks: readonly WireTrackRow[] = [
  {
    track: "track/week",
    cycles: [
      {
        cycle: "cycle/a",
        interval: {
          startTime: wall("2026-12-14T00:00:00"),
          endTime: wall("2026-12-21T00:00:00"),
        },
      },
    ],
  },
  {
    track: "track/day",
    cycles: [],
  },
];

function paintInput(): BoardPaintInput {
  return {
    planId: "plan/home",
    goals: new Map(),
    blocks: [],
    parents: [],
    tracks,
    schedule: [],
    dues: [],
    timeZone: zone,
    nowMs: Date.parse("2026-12-16T12:00:00Z"),
    searchQuery: "",
    searchFocusGoal: null,
    selectedGoal: null,
    reviewableCycles: new Set(),
  };
}

function hitLayout() {
  const width = 800;
  const camera = defaultCalendarCamera({
    nowMs: Date.parse("2026-12-16T12:00:00Z"),
    trackCount: 2,
  });
  return layoutCalendarHits({
    layout: layoutCalendarTracks({
      tracks,
      camera,
      viewportWidth: width,
      padLeft: 92,
      padRight: 12,
      minColumnWidth: TRACK_MIN_WIDTH_PX,
      compressedMinWidth: TRACK_COMPRESSED_MIN_WIDTH_PX,
    }),
    width,
    calendarTop: 0,
    calendarHeight: 500,
    nowMs: Date.parse("2026-12-16T12:00:00Z"),
  });
}

test("resize projection uses the gesture track column even when the pointer is over another track", () => {
  const layout = hitLayout();
  const weekColumn = layout.columns.find((row) => row.track === "track/week");
  const dayColumn = layout.columns.find((row) => row.track === "track/day");
  assert.notEqual(weekColumn, undefined);
  assert.notEqual(dayColumn, undefined);
  if (weekColumn === undefined || dayColumn === undefined) return;
  const y = 180;
  const weekInstant = instantOnTrack({
    layout,
    track: "track/week",
    y,
  });
  const dayInstant = instantOnTrack({
    layout,
    track: "track/day",
    y,
  });
  assert.notEqual(weekInstant, null);
  assert.notEqual(dayInstant, null);
  if (weekInstant === null || dayInstant === null) return;
  assert.notEqual(weekInstant, dayInstant);
  const preview = cyclePreview({
    gesture: {
      kind: "resize",
      pointerId: 1,
      cycle: "cycle/a",
      track: "track/week",
      edge: "end",
      startX: weekColumn.x + 20,
      startY: 100,
      dragging: true,
    },
    paint: paintInput(),
    point: { x: dayColumn.x + 20, y },
    layout,
  });
  assert.notEqual(preview, null);
  if (preview === null) return;
  const start = resolveInstantMs(wall("2026-12-14T00:00:00"));
  assert.equal(preview.interval.startMs, start);
});

test("tray drop of an already unscheduled goal does not unschedule", () => {
  const intent = dropGoalIntent({
    goal: "goal/notes",
    point: { x: 40, y: 420 },
    paint: paintInput(),
    layout: hitLayout(),
    trayTop: 400,
    trayHeight: 120,
  });
  assert.equal(intent, null);
});
