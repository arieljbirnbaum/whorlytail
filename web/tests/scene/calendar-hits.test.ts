import assert from "node:assert/strict";
import { test } from "node:test";
import type { WireTrackRow } from "../../src/domain/tracks.ts";
import {
  cycleEdgeAt,
  layoutCalendarHits,
} from "../../src/scene/calendar-hits.ts";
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
    track: "track/hour",
    cycles: [
      {
        cycle: "cycle/short-a",
        interval: {
          startTime: wall("2026-12-14T08:00:00"),
          endTime: wall("2026-12-14T09:00:00"),
        },
      },
      {
        cycle: "cycle/short-b",
        interval: {
          startTime: wall("2026-12-14T10:00:00"),
          endTime: wall("2026-12-14T11:00:00"),
        },
      },
      {
        cycle: "cycle/long",
        interval: {
          startTime: wall("2026-12-15T00:00:00"),
          endTime: wall("2026-12-16T00:00:00"),
        },
      },
    ],
  },
];

test("a cycle clipped by the calendar viewport does not treat the viewport edge as a start or end", () => {
  const width = 800;
  const calendarTop = 0;
  const calendarHeight = 400;
  const camera = defaultCalendarCamera({
    nowMs: Date.parse("2026-12-15T12:00:00Z"),
    trackCount: 1,
  });
  const layout = layoutCalendarHits({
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
    calendarTop,
    calendarHeight,
    nowMs: Date.parse("2026-12-15T12:00:00Z"),
  });
  const hit = layout.cycleHits.find((row) => row.cycle === "cycle/long");
  assert.notEqual(hit, undefined);
  if (hit === undefined) return;
  assert.equal(hit.startVisible, false);
  assert.equal(hit.endVisible, false);
  assert.equal(cycleEdgeAt(hit, hit.y), null);
  assert.equal(cycleEdgeAt(hit, hit.y + hit.height), null);
});
