import assert from "node:assert/strict";
import { test } from "node:test";
import { localPartsInZone } from "../../src/domain/datetime.ts";
import type { WireTrackRow } from "../../src/domain/tracks.ts";
import {
  applyScrollDelta,
  centeredTrackIndex,
  clampTrackOriginX,
  DEFAULT_SCALE_ZOOM,
  DEFAULT_TIME_ZOOM,
  instantToY,
  jumpCameraToCycle,
  jumpCameraToNow,
  layoutTrackColumns,
  nowPolyline,
  RHYTHM_HEIGHT_PX,
  rhythmHeightPx,
  rhythmLabels,
  scalesForTracks,
  scrollDeltaFromPixels,
  TRACK_COMPRESSED_MIN_WIDTH_PX,
  TRACK_MIN_WIDTH_PX,
  trackRhythmMs,
  tracksForCalendar,
  zoomTimeAt,
} from "../../src/scene/projection.ts";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;

function fixedInterval(
  startMs: number,
  endMs: number,
): WireTrackRow["cycles"][number]["interval"] {
  return {
    startTime: {
      fixed: { instant: new Date(startMs).toISOString(), timeZone: "UTC" },
    },
    endTime: {
      fixed: { instant: new Date(endMs).toISOString(), timeZone: "UTC" },
    },
  };
}

test("track rhythm uses median cycle duration", () => {
  const track: WireTrackRow = {
    track: "t/week",
    cycles: [
      { cycle: "c/a", interval: fixedInterval(0, WEEK) },
      { cycle: "c/b", interval: fixedInterval(WEEK, WEEK + 2 * WEEK) },
      { cycle: "c/c", interval: fixedInterval(3 * WEEK, 3 * WEEK + WEEK) },
    ],
  };
  assert.equal(trackRhythmMs(track, 0), WEEK);
});

test("empty tracks fall back to coarser-to-finer hierarchy", () => {
  const empty: WireTrackRow = { track: "t/empty", cycles: [] };
  assert.equal(trackRhythmMs(empty, 0), WEEK);
  assert.equal(trackRhythmMs(empty, 1), DAY);
  assert.equal(trackRhythmMs(empty, 2), 6 * 60 * 60 * 1000);
});

test("equal rhythm spans share height across tracks with different scales", () => {
  const tracks: WireTrackRow[] = [
    {
      track: "t/coarse",
      cycles: [{ cycle: "c/w", interval: fixedInterval(0, WEEK) }],
    },
    {
      track: "t/fine",
      cycles: [{ cycle: "c/d", interval: fixedInterval(0, DAY) }],
    },
  ];
  const scales = scalesForTracks({
    tracks,
    rhythmHeightPx: RHYTHM_HEIGHT_PX,
  });
  const coarse = scales[0];
  const fine = scales[1];
  if (coarse === undefined || fine === undefined) {
    assert.fail("expected two scales");
  }
  const weekHeight = WEEK * coarse.pxPerMs;
  const dayHeight = DAY * fine.pxPerMs;
  assert.ok(Math.abs(weekHeight - dayHeight) < 0.001);
  assert.ok(fine.pxPerMs > coarse.pxPerMs);
});

test("viewed instant maps to the shared align line on every track", () => {
  const scales = scalesForTracks({
    tracks: [
      {
        track: "t/a",
        cycles: [{ cycle: "c/a", interval: fixedInterval(0, WEEK) }],
      },
      {
        track: "t/b",
        cycles: [{ cycle: "c/b", interval: fixedInterval(0, DAY) }],
      },
    ],
    rhythmHeightPx: RHYTHM_HEIGHT_PX,
  });
  const viewed = 1_700_000_000_000;
  const alignY = 240;
  for (const scale of scales) {
    const y = instantToY({
      instantMs: viewed,
      viewedInstantMs: viewed,
      alignY,
      pxPerMs: scale.pxPerMs,
    });
    assert.equal(y, alignY);
  }
});

test("shared Δt scroll moves tracks at different pixel speeds", () => {
  const scales = scalesForTracks({
    tracks: [
      {
        track: "t/a",
        cycles: [{ cycle: "c/a", interval: fixedInterval(0, WEEK) }],
      },
      {
        track: "t/b",
        cycles: [{ cycle: "c/b", interval: fixedInterval(0, DAY) }],
      },
    ],
    rhythmHeightPx: RHYTHM_HEIGHT_PX,
  });
  const coarse = scales[0];
  const fine = scales[1];
  if (coarse === undefined || fine === undefined) {
    assert.fail("expected two scales");
  }
  const delta = scrollDeltaFromPixels({
    deltaYPx: 96,
    centeredPxPerMs: coarse.pxPerMs,
  });
  const next = applyScrollDelta({
    camera: {
      viewedInstantMs: 0,
      trackOriginX: 0,
      timeZoom: DEFAULT_TIME_ZOOM,
      scaleZoom: DEFAULT_SCALE_ZOOM,
      scaleFocus: 0,
    },
    delta,
  });
  assert.ok(Math.abs(next.viewedInstantMs - WEEK) < 1);
  const alignY = 200;
  const coarseShift = instantToY({
    instantMs: 0,
    viewedInstantMs: next.viewedInstantMs,
    alignY,
    pxPerMs: coarse.pxPerMs,
  });
  const fineShift = instantToY({
    instantMs: 0,
    viewedInstantMs: next.viewedInstantMs,
    alignY,
    pxPerMs: fine.pxPerMs,
  });
  assert.ok(Math.abs(coarseShift - (alignY - 96)) < 0.001);
  assert.ok(Math.abs(fineShift - (alignY - 96 * (WEEK / DAY))) < 0.001);
});

test("jump to now recenters the viewed instant", () => {
  const jumped = jumpCameraToNow({
    camera: {
      viewedInstantMs: 1000,
      trackOriginX: 40,
      timeZoom: DEFAULT_TIME_ZOOM,
      scaleZoom: DEFAULT_SCALE_ZOOM,
      scaleFocus: 1,
    },
    nowMs: 5000,
  });
  assert.equal(jumped.viewedInstantMs, 5000);
  assert.equal(jumped.trackOriginX, 40);
});

test("jump to cycle centers the viewed instant on that cycle", () => {
  const start = Date.parse("2026-12-08T00:00:00.000Z");
  const end = Date.parse("2026-12-15T00:00:00.000Z");
  const jumped = jumpCameraToCycle({
    camera: {
      viewedInstantMs: 1000,
      trackOriginX: 40,
      timeZoom: DEFAULT_TIME_ZOOM,
      scaleZoom: DEFAULT_SCALE_ZOOM,
      scaleFocus: 0,
    },
    tracks: [
      {
        track: "t/week",
        cycles: [{ cycle: "c/week", interval: fixedInterval(start, end) }],
      },
    ],
    cycle: "c/week",
    viewportWidth: 800,
    padX: 12,
    minColumnWidth: 148,
  });
  assert.ok(jumped);
  assert.equal(jumped.viewedInstantMs, (start + end) / 2);
});

test("viewport may show a subset of tracks", () => {
  const scales = scalesForTracks({
    tracks: [
      { track: "t/0", cycles: [] },
      { track: "t/1", cycles: [] },
      { track: "t/2", cycles: [] },
      { track: "t/3", cycles: [] },
      { track: "t/4", cycles: [] },
    ],
    rhythmHeightPx: RHYTHM_HEIGHT_PX,
  });
  const narrow = layoutTrackColumns({
    scales,
    viewportWidth: 320,
    padX: 12,
    minColumnWidth: TRACK_MIN_WIDTH_PX,
    compressedMinWidth: TRACK_COMPRESSED_MIN_WIDTH_PX,
    trackOriginX: 0,
    scaleZoom: DEFAULT_SCALE_ZOOM,
    scaleFocus: 0,
  });
  const visibleCount = narrow.filter((column) => column.visible).length;
  assert.ok(visibleCount < scales.length);
  assert.ok(visibleCount >= 1);

  const origin = clampTrackOriginX({
    trackOriginX: 10_000,
    trackCount: scales.length,
    viewportWidth: 320,
    padX: 12,
    minColumnWidth: TRACK_MIN_WIDTH_PX,
    compressedMinWidth: TRACK_COMPRESSED_MIN_WIDTH_PX,
    scaleZoom: DEFAULT_SCALE_ZOOM,
    scaleFocus: 0,
  });
  const scrolled = layoutTrackColumns({
    scales,
    viewportWidth: 320,
    padX: 12,
    minColumnWidth: TRACK_MIN_WIDTH_PX,
    compressedMinWidth: TRACK_COMPRESSED_MIN_WIDTH_PX,
    trackOriginX: origin,
    scaleZoom: DEFAULT_SCALE_ZOOM,
    scaleFocus: 0,
  });
  assert.ok(scrolled.some((column) => column.visible));
});

test("rhythm ticks format in the plan timezone", () => {
  const viewed = Date.parse("2026-12-14T23:00:00.000Z");
  const labels = rhythmLabels({
    rhythmMs: WEEK,
    viewedInstantMs: viewed,
    alignY: 200,
    pxPerMs: 96 / WEEK,
    viewportTop: 20,
    viewportBottom: 380,
    timeZone: "Europe/Berlin",
  });
  assert.ok(labels.length > 0);
  for (const label of labels) {
    assert.equal(/^W\d+$/.test(label.text), false);
    assert.equal(/\d{1,2} [A-Z][a-z]{2}/.test(label.text), true);
  }
});

test("day ticks land on local midnight in the plan timezone", () => {
  const viewed = Date.parse("2026-12-15T18:00:00.000Z");
  for (const timeZone of ["America/New_York", "Europe/Berlin"]) {
    const labels = rhythmLabels({
      rhythmMs: DAY,
      viewedInstantMs: viewed,
      alignY: 200,
      pxPerMs: 96 / DAY,
      viewportTop: 20,
      viewportBottom: 380,
      timeZone,
    });
    assert.ok(labels.length > 0);
    for (const label of labels) {
      const parts = localPartsInZone(label.instantMs, timeZone);
      if (parts === null) assert.fail(`expected local parts in ${timeZone}`);
      assert.equal(parts.hour, 0);
      assert.equal(parts.minute, 0);
    }
  }
});

test("week ticks land on local Monday midnight", () => {
  const viewed = Date.parse("2026-12-16T15:00:00.000Z");
  const timeZone = "America/New_York";
  const labels = rhythmLabels({
    rhythmMs: WEEK,
    viewedInstantMs: viewed,
    alignY: 200,
    pxPerMs: 96 / WEEK,
    viewportTop: 20,
    viewportBottom: 380,
    timeZone,
  });
  assert.ok(labels.length > 0);
  for (const label of labels) {
    const parts = localPartsInZone(label.instantMs, timeZone);
    if (parts === null) assert.fail("expected local parts");
    assert.equal(parts.hour, 0);
    assert.equal(parts.minute, 0);
    const weekday = new Date(
      Date.UTC(parts.year, parts.month - 1, parts.day),
    ).getUTCDay();
    assert.equal(weekday, 1);
  }
});

test("hourly ticks keep stepping across DST gaps and folds", () => {
  const cases = [
    {
      timeZone: "America/New_York",
      springMs: Date.parse("2026-03-08T07:00:00.000Z"),
      fallMs: Date.parse("2026-11-01T06:00:00.000Z"),
    },
    {
      timeZone: "Europe/Berlin",
      springMs: Date.parse("2026-03-29T01:00:00.000Z"),
      fallMs: Date.parse("2026-10-25T01:00:00.000Z"),
    },
  ] as const;
  for (const zone of cases) {
    for (const rhythmMs of [HOUR, 3 * HOUR]) {
      for (const viewed of [zone.springMs, zone.fallMs]) {
        const labels = rhythmLabels({
          rhythmMs,
          viewedInstantMs: viewed,
          alignY: 400,
          pxPerMs: 96 / rhythmMs,
          viewportTop: 20,
          viewportBottom: 20 + 96 * 14,
          timeZone: zone.timeZone,
        });
        assert.ok(
          labels.length >= 8,
          `${zone.timeZone} ${String(rhythmMs / HOUR)}h around ${new Date(viewed).toISOString()} stopped at ${String(labels.length)} labels`,
        );
        assert.ok(
          labels.some((label) => label.instantMs < viewed),
          `${zone.timeZone} missing ticks before the DST instant`,
        );
        assert.ok(
          labels.some((label) => label.instantMs > viewed),
          `${zone.timeZone} missing ticks after the DST instant`,
        );
        for (let index = 1; index < labels.length; index += 1) {
          const previous = labels[index - 1];
          const current = labels[index];
          if (previous === undefined || current === undefined) {
            assert.fail("expected consecutive rhythm labels");
          }
          assert.equal(current.instantMs - previous.instantMs, rhythmMs);
        }
      }
    }
  }
});

test("centered track is the column nearest viewport center", () => {
  const scales = scalesForTracks({
    tracks: [
      { track: "t/0", cycles: [] },
      { track: "t/1", cycles: [] },
      { track: "t/2", cycles: [] },
    ],
    rhythmHeightPx: RHYTHM_HEIGHT_PX,
  });
  const columns = layoutTrackColumns({
    scales,
    viewportWidth: 600,
    padX: 0,
    minColumnWidth: 100,
    compressedMinWidth: TRACK_COMPRESSED_MIN_WIDTH_PX,
    trackOriginX: 0,
    scaleZoom: DEFAULT_SCALE_ZOOM,
    scaleFocus: 1,
  });
  assert.equal(centeredTrackIndex({ columns, viewportWidth: 600 }), 1);
});

test("calendar tracks run coarser to finer left to right", () => {
  const tracks = tracksForCalendar([
    {
      track: "t/day",
      cycles: [{ cycle: "c/d", interval: fixedInterval(0, DAY) }],
    },
    {
      track: "t/week",
      cycles: [{ cycle: "c/w", interval: fixedInterval(0, WEEK) }],
    },
    {
      track: "t/hour",
      cycles: [{ cycle: "c/h", interval: fixedInterval(0, HOUR * 6) }],
    },
  ]);
  assert.deepEqual(
    tracks.map((track) => track.track),
    ["t/week", "t/day", "t/hour"],
  );
});

test("time zoom keeps the instant under the cursor", () => {
  const pxPerMs = rhythmHeightPx(DEFAULT_TIME_ZOOM) / WEEK;
  const camera = {
    viewedInstantMs: 1_000_000,
    trackOriginX: 0,
    timeZoom: DEFAULT_TIME_ZOOM,
    scaleZoom: DEFAULT_SCALE_ZOOM,
    scaleFocus: 0,
  };
  const alignY = 200;
  const cursorY = 260;
  const before = instantToY({
    instantMs: camera.viewedInstantMs + (cursorY - alignY) / pxPerMs,
    viewedInstantMs: camera.viewedInstantMs,
    alignY,
    pxPerMs,
  });
  const zoomed = zoomTimeAt({
    camera,
    factor: 1.5,
    cursorY,
    alignY,
    pxPerMs,
  });
  const after = instantToY({
    instantMs: camera.viewedInstantMs + (cursorY - alignY) / pxPerMs,
    viewedInstantMs: zoomed.viewedInstantMs,
    alignY,
    pxPerMs: pxPerMs * (zoomed.timeZoom / camera.timeZoom),
  });
  assert.ok(Math.abs(before - cursorY) < 0.001);
  assert.ok(Math.abs(after - cursorY) < 0.001);
});

test("now polyline steps in gutters and ends in an edge tick when off-screen", () => {
  const scales = scalesForTracks({
    tracks: [
      {
        track: "t/week",
        cycles: [{ cycle: "c/w", interval: fixedInterval(0, WEEK) }],
      },
      {
        track: "t/day",
        cycles: [{ cycle: "c/d", interval: fixedInterval(0, DAY) }],
      },
    ],
    rhythmHeightPx: RHYTHM_HEIGHT_PX,
  });
  const columns = layoutTrackColumns({
    scales,
    viewportWidth: 600,
    padX: 12,
    minColumnWidth: 100,
    compressedMinWidth: TRACK_COMPRESSED_MIN_WIDTH_PX,
    trackOriginX: 0,
    scaleZoom: DEFAULT_SCALE_ZOOM,
    scaleFocus: 0.5,
  });
  const aligned = nowPolyline({
    columns,
    nowMs: 0,
    viewedInstantMs: 0,
    alignY: 200,
    viewportTop: 20,
    viewportBottom: 380,
    columnGap: 6,
  });
  assert.equal(aligned.edgeTick, null);
  assert.ok(aligned.points.length >= 4);
  const first = aligned.points[0];
  const last = aligned.points[aligned.points.length - 1];
  if (first === undefined || last === undefined) {
    assert.fail("expected polyline points");
  }
  assert.equal(first.y, 200);
  assert.equal(last.y, 200);

  const scrolled = nowPolyline({
    columns,
    nowMs: 0,
    viewedInstantMs: WEEK,
    alignY: 200,
    viewportTop: 20,
    viewportBottom: 380,
    columnGap: 6,
  });
  assert.ok(scrolled.edgeTick !== null);
  if (scrolled.edgeTick === null) assert.fail("expected an edge tick");
  assert.equal(scrolled.edgeTick.direction, "up");
  assert.equal(scrolled.edgeTick.y, 20);
});
