import assert from "node:assert/strict";
import { test } from "node:test";
import { localPartsInZone } from "../../src/domain/datetime.ts";
import type { WireTrackRow } from "../../src/domain/tracks.ts";
import {
  applyScrollDelta,
  calendarFocusCenterX,
  calendarMinColumnWidth,
  centeredTrackIndex,
  clampTrackOriginX,
  columnWidths,
  cycleLabelFrame,
  DEFAULT_SCALE_ZOOM,
  DEFAULT_TIME_ZOOM,
  defaultMobileScaleFocus,
  defaultScaleFocus,
  instantToY,
  jumpCameraToCycle,
  jumpCameraToNow,
  layoutCalendarTracks,
  layoutTrackColumns,
  MIN_CYCLE_LABEL_WIDTH_PX,
  MOBILE_TRACK_PEEK_PX,
  nowPolyline,
  originToCenterFocus,
  panScaleFocus,
  RHYTHM_HEIGHT_PX,
  recenterScaleFocus,
  resetScaleFraming,
  rhythmHeightPx,
  rhythmLabels,
  scalesForTracks,
  scrollDeltaFromPixels,
  TRACK_COMPRESSED_MIN_WIDTH_PX,
  TRACK_MIN_WIDTH_PX,
  trackIndexAtX,
  trackRhythmMs,
  tracksForCalendar,
  zoomScaleAt,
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
    padLeft: 92,
    padRight: 12,
    minColumnWidth: 148,
    compressedMinWidth: 72,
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
    padLeft: 12,
    padRight: 12,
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
    padLeft: 12,
    padRight: 12,
    minColumnWidth: TRACK_MIN_WIDTH_PX,
    compressedMinWidth: TRACK_COMPRESSED_MIN_WIDTH_PX,
    scaleZoom: DEFAULT_SCALE_ZOOM,
    scaleFocus: 0,
  });
  const scrolled = layoutTrackColumns({
    scales,
    viewportWidth: 320,
    padLeft: 12,
    padRight: 12,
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
    padLeft: 0,
    padRight: 0,
    minColumnWidth: 100,
    compressedMinWidth: TRACK_COMPRESSED_MIN_WIDTH_PX,
    trackOriginX: 0,
    scaleZoom: DEFAULT_SCALE_ZOOM,
    scaleFocus: 1,
  });
  assert.equal(
    centeredTrackIndex({
      columns,
      viewportWidth: 600,
      padLeft: 0,
      padRight: 0,
    }),
    1,
  );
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
    padLeft: 12,
    padRight: 12,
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
    viewportWidth: 600,
    padRight: 12,
    edgeTickTop: 20,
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
    viewportWidth: 600,
    padRight: 12,
    edgeTickTop: 20,
  });
  assert.ok(scrolled.edgeTick !== null);
  if (scrolled.edgeTick === null) assert.fail("expected an edge tick");
  assert.equal(scrolled.edgeTick.direction, "up");
  assert.equal(scrolled.edgeTick.y, 20);

  for (let index = 1; index < aligned.points.length; index += 1) {
    const previous = aligned.points[index - 1];
    const current = aligned.points[index];
    if (previous === undefined || current === undefined) {
      assert.fail("expected consecutive polyline points");
    }
    assert.equal(previous.x === current.x && previous.y === current.y, false);
  }

  const later = nowPolyline({
    columns,
    nowMs: WEEK,
    viewedInstantMs: 0,
    alignY: 200,
    viewportTop: 20,
    viewportBottom: 380,
    columnGap: 6,
    viewportWidth: 600,
    padRight: 12,
    edgeTickTop: 20,
  });
  assert.ok(later.edgeTick !== null);
  if (later.edgeTick === null) assert.fail("expected a down edge tick");
  assert.equal(later.edgeTick.direction, "down");
  assert.equal(later.edgeTick.y, 380);
});

test("off-screen Now edge tick stays inside the viewport right edge", () => {
  const columns = [
    {
      track: "t/week",
      x: 420,
      width: 260,
      visible: true,
      scale: {
        track: "t/week",
        rhythmMs: WEEK,
        pxPerMs: RHYTHM_HEIGHT_PX / WEEK,
      },
    },
  ];
  const polyline = nowPolyline({
    columns,
    nowMs: 0,
    viewedInstantMs: WEEK * 8,
    alignY: 200,
    viewportTop: 20,
    viewportBottom: 380,
    columnGap: 6,
    viewportWidth: 600,
    padRight: 12,
    edgeTickTop: 20,
  });
  assert.ok(polyline.edgeTick !== null);
  if (polyline.edgeTick === null) assert.fail("expected a clamped edge tick");
  const unclampedTickX = 420 + Math.max(24, 260 - 6) - 10;
  assert.ok(unclampedTickX > 600 - 12 - 14);
  assert.equal(polyline.edgeTick.x, 600 - 12 - 14);
  const raised = nowPolyline({
    columns,
    nowMs: 0,
    viewedInstantMs: WEEK * 8,
    alignY: 200,
    viewportTop: 20,
    viewportBottom: 380,
    columnGap: 6,
    viewportWidth: 600,
    padRight: 12,
    edgeTickTop: 36,
  });
  if (raised.edgeTick === null) assert.fail("expected a raised edge tick");
  assert.equal(raised.edgeTick.y, 36);
  const last = polyline.points[polyline.points.length - 1];
  if (last === undefined) assert.fail("expected a polyline endpoint");
  assert.equal(last.x, 600 - 12);
});

test("cycle labels shrink to the remaining card width and skip narrow remnants", () => {
  const open = cycleLabelFrame({
    columnX: 120,
    colInner: 160,
    padLeft: 92,
  });
  assert.equal(open.labelX, 138);
  assert.equal(open.innerTextWidth, 124);
  assert.ok(open.innerTextWidth >= MIN_CYCLE_LABEL_WIDTH_PX);

  const guttered = cycleLabelFrame({
    columnX: 20,
    colInner: 160,
    padLeft: 92,
  });
  assert.equal(guttered.labelX, 100);
  assert.equal(guttered.innerTextWidth, 62);
  assert.ok(guttered.innerTextWidth >= MIN_CYCLE_LABEL_WIDTH_PX);

  const remnant = cycleLabelFrame({
    columnX: -40,
    colInner: 160,
    padLeft: 92,
  });
  assert.equal(remnant.labelX, 100);
  assert.equal(remnant.innerTextWidth, 2);
  assert.ok(remnant.innerTextWidth < MIN_CYCLE_LABEL_WIDTH_PX);
});

test("column widths keep a Now gutter and a narrow right pad", () => {
  const equal = columnWidths({
    trackCount: 3,
    viewportWidth: 600,
    padLeft: 92,
    padRight: 12,
    minColumnWidth: TRACK_MIN_WIDTH_PX,
    compressedMinWidth: TRACK_COMPRESSED_MIN_WIDTH_PX,
    scaleZoom: DEFAULT_SCALE_ZOOM,
    scaleFocus: 1,
  });
  assert.equal(equal.length, 3);
  const first = equal[0];
  const second = equal[1];
  const third = equal[2];
  if (first === undefined || second === undefined || third === undefined) {
    assert.fail("expected three column widths");
  }
  assert.ok(Math.abs(first - second) < 0.001);
  assert.ok(Math.abs(second - third) < 0.001);
  const inner = 600 - 92 - 12;
  assert.ok(
    Math.abs(first * 3 - Math.max(inner, TRACK_MIN_WIDTH_PX * 3)) < 0.001,
  );

  const focused = columnWidths({
    trackCount: 3,
    viewportWidth: 600,
    padLeft: 92,
    padRight: 12,
    minColumnWidth: TRACK_MIN_WIDTH_PX,
    compressedMinWidth: TRACK_COMPRESSED_MIN_WIDTH_PX,
    scaleZoom: 2.4,
    scaleFocus: 1,
  });
  const focusedMid = focused[1];
  const focusedLeft = focused[0];
  if (focusedMid === undefined || focusedLeft === undefined) {
    assert.fail("expected focused column widths");
  }
  assert.ok(focusedMid > focusedLeft);
});

test("scale zoom focuses the hovered track", () => {
  const zoomed = zoomScaleAt({
    camera: {
      viewedInstantMs: 10,
      trackOriginX: 4,
      timeZoom: DEFAULT_TIME_ZOOM,
      scaleZoom: DEFAULT_SCALE_ZOOM,
      scaleFocus: 0,
    },
    factor: 1.8,
    focusIndex: 2,
    trackCount: 4,
  });
  assert.equal(zoomed.viewedInstantMs, 10);
  assert.equal(zoomed.trackOriginX, 4);
  assert.ok(zoomed.scaleZoom > DEFAULT_SCALE_ZOOM);
  assert.equal(zoomed.scaleFocus, 2);
});

test("scale focus pan clamps to the track range", () => {
  const panned = panScaleFocus({
    camera: {
      viewedInstantMs: 10,
      trackOriginX: 0,
      timeZoom: DEFAULT_TIME_ZOOM,
      scaleZoom: 2,
      scaleFocus: 1,
    },
    deltaFocus: 8,
    trackCount: 3,
  });
  assert.equal(panned.scaleFocus, 2);
  const back = panScaleFocus({
    camera: panned,
    deltaFocus: -9,
    trackCount: 3,
  });
  assert.equal(back.scaleFocus, 0);
});

test("origin centers the focused column", () => {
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
    padLeft: 92,
    padRight: 12,
    minColumnWidth: TRACK_MIN_WIDTH_PX,
    compressedMinWidth: TRACK_COMPRESSED_MIN_WIDTH_PX,
    trackOriginX: 0,
    scaleZoom: 2.2,
    scaleFocus: 1,
  });
  const origin = originToCenterFocus({
    viewportWidth: 600,
    padLeft: 92,
    padRight: 12,
    columns,
    scaleFocus: 1,
  });
  const shifted = layoutTrackColumns({
    scales,
    viewportWidth: 600,
    padLeft: 92,
    padRight: 12,
    minColumnWidth: TRACK_MIN_WIDTH_PX,
    compressedMinWidth: TRACK_COMPRESSED_MIN_WIDTH_PX,
    trackOriginX: origin,
    scaleZoom: 2.2,
    scaleFocus: 1,
  });
  const focused = shifted[1];
  if (focused === undefined) assert.fail("expected a focused column");
  const mid = focused.x + focused.width / 2;
  const focusCenter = calendarFocusCenterX({
    viewportWidth: 600,
    padLeft: 92,
    padRight: 12,
  });
  assert.ok(Math.abs(mid - focusCenter) < 0.001);
});

test("reset scale framing restores the default zooms", () => {
  const reset = resetScaleFraming({
    camera: {
      viewedInstantMs: 42,
      trackOriginX: 80,
      timeZoom: 2,
      scaleZoom: 2.5,
      scaleFocus: 0,
    },
    trackCount: 5,
  });
  assert.equal(reset.viewedInstantMs, 42);
  assert.equal(reset.trackOriginX, 0);
  assert.equal(reset.timeZoom, DEFAULT_TIME_ZOOM);
  assert.equal(reset.scaleZoom, DEFAULT_SCALE_ZOOM);
  assert.equal(reset.scaleFocus, 2);
});

test("track index at x hits columns and clamps outside the strip", () => {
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
    padLeft: 92,
    padRight: 12,
    minColumnWidth: 100,
    compressedMinWidth: TRACK_COMPRESSED_MIN_WIDTH_PX,
    trackOriginX: 0,
    scaleZoom: DEFAULT_SCALE_ZOOM,
    scaleFocus: 1,
  });
  const first = columns[0];
  const second = columns[1];
  if (first === undefined || second === undefined) {
    assert.fail("expected laid out columns");
  }
  assert.equal(trackIndexAtX({ columns, x: first.x + 4 }), 0);
  assert.equal(trackIndexAtX({ columns, x: second.x + 4 }), 1);
  assert.equal(trackIndexAtX({ columns, x: first.x - 20 }), 0);
  assert.equal(trackIndexAtX({ columns, x: 10_000 }), columns.length - 1);
});

test("a 390-wide Plan keeps one focused track with neighbour peeks", () => {
  const tracks: WireTrackRow[] = [
    {
      track: "t/week",
      cycles: [{ cycle: "c/w", interval: fixedInterval(0, WEEK) }],
    },
    {
      track: "t/day",
      cycles: [{ cycle: "c/d", interval: fixedInterval(0, DAY) }],
    },
    {
      track: "t/hour",
      cycles: [{ cycle: "c/h", interval: fixedInterval(0, HOUR * 6) }],
    },
  ];
  const padLeft = 68;
  const padRight = 12;
  const minColumnWidth = calendarMinColumnWidth({
    viewportWidth: 390,
    padLeft,
    padRight,
    trackCount: tracks.length,
  });
  const inner = 390 - padLeft - padRight;
  assert.equal(minColumnWidth, inner - MOBILE_TRACK_PEEK_PX * 2);
  assert.ok(minColumnWidth >= 240);
  const framed = layoutCalendarTracks({
    tracks,
    camera: {
      viewedInstantMs: 0,
      trackOriginX: 0,
      timeZoom: DEFAULT_TIME_ZOOM,
      scaleZoom: DEFAULT_SCALE_ZOOM,
      scaleFocus: 1,
    },
    viewportWidth: 390,
    padLeft,
    padRight,
    minColumnWidth,
    compressedMinWidth: TRACK_COMPRESSED_MIN_WIDTH_PX,
  });
  const recentered = recenterScaleFocus({
    camera: {
      viewedInstantMs: 0,
      trackOriginX: 0,
      timeZoom: DEFAULT_TIME_ZOOM,
      scaleZoom: DEFAULT_SCALE_ZOOM,
      scaleFocus: 1,
    },
    tracks,
    viewportWidth: 390,
    padLeft,
    padRight,
    minColumnWidth,
    compressedMinWidth: TRACK_COMPRESSED_MIN_WIDTH_PX,
  });
  const columns = layoutTrackColumns({
    scales: framed.scales,
    viewportWidth: 390,
    padLeft,
    padRight,
    minColumnWidth,
    compressedMinWidth: TRACK_COMPRESSED_MIN_WIDTH_PX,
    trackOriginX: recentered.trackOriginX,
    scaleZoom: DEFAULT_SCALE_ZOOM,
    scaleFocus: 1,
  });
  const focused = columns[1];
  const left = columns[0];
  const right = columns[2];
  if (focused === undefined || left === undefined || right === undefined) {
    assert.fail("expected three laid out tracks");
  }
  assert.ok(focused.width >= 240);
  const focusCenter = calendarFocusCenterX({
    viewportWidth: 390,
    padLeft,
    padRight,
  });
  assert.ok(Math.abs(focused.x + focused.width / 2 - focusCenter) < 0.001);
  assert.equal(
    centeredTrackIndex({
      columns,
      viewportWidth: 390,
      padLeft,
      padRight,
    }),
    1,
  );
  assert.ok(left.visible);
  assert.ok(right.visible);
  assert.ok(left.x + left.width > 0);
  assert.ok(right.x < 390);
  const focusedLabel = cycleLabelFrame({
    columnX: focused.x,
    colInner: Math.max(24, focused.width - 6),
    padLeft,
  });
  assert.ok(focusedLabel.innerTextWidth >= 160);
});

test("a 390-wide Plan with four tracks centers an integer neighbour focus", () => {
  const tracks: WireTrackRow[] = [
    {
      track: "t/day",
      cycles: [{ cycle: "c/d", interval: fixedInterval(0, DAY) }],
    },
    {
      track: "t/quarter",
      cycles: [{ cycle: "c/q", interval: fixedInterval(0, DAY * 90) }],
    },
    {
      track: "t/week",
      cycles: [{ cycle: "c/w", interval: fixedInterval(0, WEEK) }],
    },
    {
      track: "t/month",
      cycles: [{ cycle: "c/m", interval: fixedInterval(0, DAY * 30) }],
    },
  ];
  const padLeft = 68;
  const padRight = 12;
  const minColumnWidth = calendarMinColumnWidth({
    viewportWidth: 390,
    padLeft,
    padRight,
    trackCount: tracks.length,
  });
  assert.equal(defaultScaleFocus(4), 1.5);
  assert.equal(defaultMobileScaleFocus(4), 1);
  const midpoint = recenterScaleFocus({
    camera: {
      viewedInstantMs: 0,
      trackOriginX: 0,
      timeZoom: DEFAULT_TIME_ZOOM,
      scaleZoom: DEFAULT_SCALE_ZOOM,
      scaleFocus: defaultScaleFocus(4),
    },
    tracks,
    viewportWidth: 390,
    padLeft,
    padRight,
    minColumnWidth,
    compressedMinWidth: TRACK_COMPRESSED_MIN_WIDTH_PX,
  });
  const midpointLayout = layoutCalendarTracks({
    tracks,
    camera: midpoint,
    viewportWidth: 390,
    padLeft,
    padRight,
    minColumnWidth,
    compressedMinWidth: TRACK_COMPRESSED_MIN_WIDTH_PX,
  });
  const midpointLeft = midpointLayout.columns[0];
  if (midpointLeft === undefined) assert.fail("expected a quarterly column");
  assert.equal(midpointLeft.visible, false);
  const framed = recenterScaleFocus({
    camera: {
      viewedInstantMs: 0,
      trackOriginX: 0,
      timeZoom: DEFAULT_TIME_ZOOM,
      scaleZoom: DEFAULT_SCALE_ZOOM,
      scaleFocus: defaultMobileScaleFocus(4),
    },
    tracks,
    viewportWidth: 390,
    padLeft,
    padRight,
    minColumnWidth,
    compressedMinWidth: TRACK_COMPRESSED_MIN_WIDTH_PX,
  });
  const layout = layoutCalendarTracks({
    tracks,
    camera: framed,
    viewportWidth: 390,
    padLeft,
    padRight,
    minColumnWidth,
    compressedMinWidth: TRACK_COMPRESSED_MIN_WIDTH_PX,
  });
  const left = layout.columns[0];
  const focused = layout.columns[1];
  const right = layout.columns[2];
  if (left === undefined || focused === undefined || right === undefined) {
    assert.fail("expected quarterly, monthly, and weekly columns");
  }
  const focusCenter = calendarFocusCenterX({
    viewportWidth: 390,
    padLeft,
    padRight,
  });
  assert.equal(layout.tracks[1]?.track, "t/month");
  assert.ok(focused.width >= 240);
  assert.ok(focused.x > 0);
  assert.ok(focused.x + focused.width < 390);
  assert.ok(Math.abs(focused.x + focused.width / 2 - focusCenter) < 0.001);
  assert.equal(
    centeredTrackIndex({
      columns: layout.columns,
      viewportWidth: 390,
      padLeft,
      padRight,
    }),
    1,
  );
  assert.equal(left.visible, true);
  assert.equal(right.visible, true);
});

test("calendar layout orders tracks and clamps the origin", () => {
  const layout = layoutCalendarTracks({
    tracks: [
      {
        track: "t/day",
        cycles: [{ cycle: "c/d", interval: fixedInterval(0, DAY) }],
      },
      {
        track: "t/week",
        cycles: [{ cycle: "c/w", interval: fixedInterval(0, WEEK) }],
      },
    ],
    camera: {
      viewedInstantMs: 0,
      trackOriginX: 10_000,
      timeZoom: DEFAULT_TIME_ZOOM,
      scaleZoom: DEFAULT_SCALE_ZOOM,
      scaleFocus: 9,
    },
    viewportWidth: 600,
    padLeft: 92,
    padRight: 12,
    minColumnWidth: TRACK_MIN_WIDTH_PX,
    compressedMinWidth: TRACK_COMPRESSED_MIN_WIDTH_PX,
  });
  assert.deepEqual(
    layout.tracks.map((track) => track.track),
    ["t/week", "t/day"],
  );
  assert.equal(layout.camera.scaleFocus, 1);
  assert.ok(layout.camera.trackOriginX < 10_000);
  const first = layout.columns[0];
  if (first === undefined) assert.fail("expected a laid out column");
  assert.ok(first.x >= 92 - layout.camera.trackOriginX - 0.001);
});
