import { describe, expect, it } from "vitest";
import { cycleScreenRect } from "../../src/calendar/paintCalendar.ts";
import { railWidth } from "../../src/calendar/rail.ts";
import { formatTick, startOfTick } from "../../src/calendar/ticks.ts";
import type { CameraSnapshot } from "../../src/camera/CameraController.ts";
import {
  DAY_MS,
  MONTH_MS,
  QUARTER_MS,
  WEEK_MS,
} from "../../src/domain/scale.ts";
import { fixedDateTime } from "../../src/domain/time.ts";
import {
  cameraAfterCursorZoom,
  cameraAfterPan,
  cameraAfterPinch,
  cameraAfterWheelPan,
  lockPinch,
  lockPointer,
  wheelIntent,
} from "../../src/projection/gestures.ts";
import {
  idealizedInverse,
  idealizedProject,
} from "../../src/projection/idealized.ts";
import {
  buildScaleLayout,
  contentXToScale,
  scaleToContentX,
} from "../../src/projection/layout.ts";
import {
  contentXFromScreenX,
  inverseScreen,
  isochronePolyline,
  isochroneY,
  pixelsPerMs,
  projectScreen,
  screenXFromContentX,
  screenYFromTime,
  viewportFromSize,
} from "../../src/projection/screen.ts";
import type { Camera, IdealizedCamera } from "../../src/projection/types.ts";

const layout = buildScaleLayout([
  { id: "day", scale: "day", order: 0 },
  { id: "week", scale: "week", order: 1 },
  { id: "month", scale: "month", order: 2 },
  { id: "quarter", scale: "quarter", order: 3 },
]);

const duplicateLayout = buildScaleLayout([
  { id: "studio-week", scale: "week", order: 0 },
  { id: "garden-week", scale: "week", order: 1 },
  { id: "garden-month", scale: "month", order: 2 },
]);

const viewport = viewportFromSize(1440, 900, 36);

function cameraOnLayout(
  target: typeof layout,
  scale: number,
  rest: Omit<Camera, "x0">,
): Camera {
  return { ...rest, x0: scaleToContentX(target, scale) };
}

const camera = cameraOnLayout(layout, WEEK_MS, {
  t0: 1_000_000,
  zs: 1,
  zt: 1200,
});

const idealized: IdealizedCamera = {
  s0: WEEK_MS,
  t0: camera.t0,
  zs: camera.zs,
  zt: camera.zt,
};

function almostEqual(left: number, right: number, epsilon: number): void {
  expect(Math.abs(left - right)).toBeLessThan(epsilon);
}

describe("idealized projection", () => {
  it("round-trips world points", () => {
    const point = { s: DAY_MS, t: camera.t0 + DAY_MS };
    const screen = idealizedProject(point, idealized);
    const back = idealizedInverse(screen, idealized);
    almostEqual(back.s, point.s, 1e-6);
    almostEqual(back.t, point.t, 1e-6);
  });
});

describe("piecewise screen projection", () => {
  it("round-trips band and gutter samples", () => {
    const samples = [
      { s: DAY_MS, t: camera.t0 },
      { s: WEEK_MS, t: camera.t0 + DAY_MS },
      { s: Math.sqrt(WEEK_MS * MONTH_MS), t: camera.t0 - DAY_MS },
      { s: QUARTER_MS, t: camera.t0 + 2 * DAY_MS },
    ];
    for (const point of samples) {
      const screen = projectScreen(point, camera, layout, viewport);
      const back = inverseScreen(screen, camera, layout, viewport);
      almostEqual(back.s, point.s, 1e-4);
      almostEqual(back.t, point.t, 1e-3);
    }
  });

  it("keeps the t = t0 isochrone flat", () => {
    const ys: number[] = [];
    for (let x = 0; x <= viewport.width; x += 20) {
      ys.push(isochroneY(x, camera.t0, camera, layout, viewport));
    }
    for (const y of ys) {
      almostEqual(y, viewport.centerY, 1e-9);
    }
  });

  it("keeps t != t0 polylines continuous across gutters", () => {
    const time = camera.t0 + DAY_MS;
    for (let index = 0; index < layout.bands.length - 1; index += 1) {
      const band = layout.bands[index];
      const next = layout.bands[index + 1];
      if (band === undefined || next === undefined) {
        throw new Error("missing band");
      }
      const xLeft = screenXFromContentX(band.contentRight, camera, viewport);
      const xRight = screenXFromContentX(next.contentLeft, camera, viewport);
      const yBand = isochroneY(xLeft, time, camera, layout, viewport);
      const yGutterStart = isochroneY(
        xLeft + 0.0001,
        time,
        camera,
        layout,
        viewport,
      );
      const yNext = isochroneY(xRight, time, camera, layout, viewport);
      const yGutterEnd = isochroneY(
        xRight - 0.0001,
        time,
        camera,
        layout,
        viewport,
      );
      almostEqual(yBand, yGutterStart, 0.05);
      almostEqual(yNext, yGutterEnd, 0.05);
      expect(Math.abs(yBand - yNext)).toBeGreaterThan(1);
    }
  });
});

describe("isochrone polyline", () => {
  it("is flat on tracks, straight in gutters, and spans the viewport", () => {
    const time = camera.t0 + 2 * DAY_MS;
    const points = isochronePolyline(time, camera, layout, viewport);
    expect(points).toHaveLength(layout.bands.length * 2 + 2);
    expect(points[0]?.x).toBe(0);
    expect(points[points.length - 1]?.x).toBe(viewport.width);
    layout.bands.forEach((band, index) => {
      const y = screenYFromTime(time, band.scale, camera, viewport);
      expect(points[index * 2 + 1]).toEqual({
        x: screenXFromContentX(band.contentLeft, camera, viewport),
        y,
      });
      expect(points[index * 2 + 2]).toEqual({
        x: screenXFromContentX(band.contentRight, camera, viewport),
        y,
      });
    });
  });

  it("passes through the instant the pointer inverts to everywhere", () => {
    const time = camera.t0 + 2 * DAY_MS;
    const points = isochronePolyline(time, camera, layout, viewport);
    for (let index = 1; index < points.length; index += 1) {
      const from = points[index - 1];
      const to = points[index];
      if (from === undefined || to === undefined) {
        throw new Error("missing polyline point");
      }
      for (const fraction of [0.25, 0.5, 0.75]) {
        const x = from.x + (to.x - from.x) * fraction;
        const y = from.y + (to.y - from.y) * fraction;
        almostEqual(isochroneY(x, time, camera, layout, viewport), y, 1e-6);
      }
    }
  });
});

describe("gestures", () => {
  it("locks a one-point pan to the world point under the pointer", () => {
    const start = { x: 420, y: 380 };
    const lock = lockPointer(start, camera, layout, viewport);
    const moved = { x: 468, y: 341 };
    const next = cameraAfterPan(lock, moved, camera, viewport);
    const recovered = inverseScreen(moved, next, layout, viewport);
    almostEqual(recovered.s, lock.world.s, 1e-6);
    almostEqual(recovered.t, lock.world.t, 1e-3);
    almostEqual(
      contentXFromScreenX(moved.x, next, viewport),
      lock.contentX,
      1e-6,
    );
  });

  it("keeps content-space pan inside duplicate-scale track bands", () => {
    const studio = duplicateLayout.bands[0];
    const garden = duplicateLayout.bands[1];
    if (studio === undefined || garden === undefined) {
      throw new Error("missing duplicate week bands");
    }
    const startCamera = cameraOnLayout(duplicateLayout, WEEK_MS, {
      t0: 1_000_000,
      zs: 1,
      zt: 1200,
    });
    const startX = screenXFromContentX(
      studio.contentLeft + 24,
      startCamera,
      viewport,
    );
    const start = { x: startX, y: 380 };
    const lock = lockPointer(start, startCamera, duplicateLayout, viewport);
    const moved = { x: startX + 48, y: 380 };
    const next = cameraAfterPan(lock, moved, startCamera, viewport);
    almostEqual(
      contentXFromScreenX(moved.x, next, viewport),
      lock.contentX,
      1e-6,
    );

    const gardenCamera: Camera = {
      ...startCamera,
      x0: (garden.contentLeft + garden.contentRight) / 2,
    };
    const gardenStart = {
      x: screenXFromContentX(garden.contentLeft + 20, gardenCamera, viewport),
      y: 400,
    };
    const gardenLock = lockPointer(
      gardenStart,
      gardenCamera,
      duplicateLayout,
      viewport,
    );
    const gardenMoved = { x: gardenStart.x - 36, y: 400 };
    const gardenNext = cameraAfterPan(
      gardenLock,
      gardenMoved,
      gardenCamera,
      viewport,
    );
    almostEqual(
      contentXFromScreenX(gardenMoved.x, gardenNext, viewport),
      gardenLock.contentX,
      1e-6,
    );
    expect(gardenNext.x0).not.toBe(startCamera.x0);
  });

  it("locks a two-point pinch and stays stable on a degenerate axis", () => {
    const first = { x: 400, y: 300 };
    const second = { x: 620, y: 520 };
    const lock = lockPinch(first, second, camera, layout, viewport);
    const next = cameraAfterPinch(
      lock,
      { x: 380, y: 280 },
      { x: 680, y: 580 },
      camera,
      viewport,
    );
    expect(Number.isFinite(next.zs)).toBe(true);
    expect(Number.isFinite(next.zt)).toBe(true);
    expect(next.zs).toBeGreaterThan(0);
    expect(next.zt).toBeGreaterThan(0);

    const flat = lockPinch(
      { x: 400, y: 400 },
      { x: 700, y: 402 },
      camera,
      layout,
      viewport,
    );
    const afterFlat = cameraAfterPinch(
      flat,
      { x: 390, y: 400 },
      { x: 760, y: 401 },
      camera,
      viewport,
    );
    almostEqual(afterFlat.zt, camera.zt, 1e-12);

    const tall = lockPinch(
      { x: 500, y: 220 },
      { x: 503, y: 640 },
      camera,
      layout,
      viewport,
    );
    const afterTall = cameraAfterPinch(
      tall,
      { x: 500, y: 180 },
      { x: 502, y: 700 },
      camera,
      viewport,
    );
    almostEqual(afterTall.zs, camera.zs, 1e-12);
  });

  it("locks pinch to the screen midpoint across two tracks", () => {
    const day = layout.bands[0];
    const week = layout.bands[1];
    if (day === undefined || week === undefined) {
      throw new Error("missing bands");
    }
    const first = {
      x: screenXFromContentX(
        (day.contentLeft + day.contentRight) / 2,
        camera,
        viewport,
      ),
      y: 320,
    };
    const second = {
      x: screenXFromContentX(
        (week.contentLeft + week.contentRight) / 2,
        camera,
        viewport,
      ),
      y: 520,
    };
    const lock = lockPinch(first, second, camera, layout, viewport);
    const midpoint = {
      x: (first.x + second.x) / 2,
      y: (first.y + second.y) / 2,
    };
    almostEqual(
      lock.midpoint.contentX,
      lockPointer(midpoint, camera, layout, viewport).contentX,
      1e-9,
    );
    almostEqual(
      lock.midpoint.world.t,
      lockPointer(midpoint, camera, layout, viewport).world.t,
      1e-6,
    );
    const movedFirst = { x: first.x - 20, y: first.y - 10 };
    const movedSecond = { x: second.x + 30, y: second.y + 16 };
    const next = cameraAfterPinch(
      lock,
      movedFirst,
      movedSecond,
      camera,
      viewport,
    );
    const movedMid = {
      x: (movedFirst.x + movedSecond.x) / 2,
      y: (movedFirst.y + movedSecond.y) / 2,
    };
    const recovered = inverseScreen(movedMid, next, layout, viewport);
    almostEqual(recovered.t, lock.midpoint.world.t, 1e-2);
    almostEqual(
      contentXFromScreenX(movedMid.x, next, viewport),
      lock.midpoint.contentX,
      1e-6,
    );
  });

  it("never changes vertical zoom while panning horizontally", () => {
    const time = camera.t0 + 3 * DAY_MS;
    const start = { x: viewport.centerX, y: 300 };
    const lock = lockPointer(start, camera, layout, viewport);
    let dragged = camera;
    let wheeled = camera;
    for (let step = 1; step <= 60; step += 1) {
      dragged = cameraAfterPan(
        lock,
        { x: start.x - step * 12, y: start.y },
        dragged,
        viewport,
      );
      wheeled = cameraAfterWheelPan(wheeled, 12, 0, start, layout, viewport);
      for (const next of [dragged, wheeled]) {
        expect(next.zt).toBe(camera.zt);
        for (const band of layout.bands) {
          expect(pixelsPerMs(band.scale, next)).toBe(
            pixelsPerMs(band.scale, camera),
          );
          almostEqual(
            screenYFromTime(time, band.scale, next, viewport),
            screenYFromTime(time, band.scale, camera, viewport),
            1e-6,
          );
        }
      }
    }
    almostEqual(dragged.x0, camera.x0 + 720, 1e-6);
    almostEqual(wheeled.x0, camera.x0 + 720, 1e-6);
  });

  it("pans time at the scale under the pointer, including gutters", () => {
    const month = layout.bands[2];
    const quarter = layout.bands[3];
    if (month === undefined || quarter === undefined) {
      throw new Error("missing bands");
    }
    const gutterX = (month.contentRight + quarter.contentLeft) / 2;
    const cases = [
      { contentX: month.contentLeft + 40, scale: MONTH_MS },
      { contentX: quarter.contentLeft + 40, scale: QUARTER_MS },
      { contentX: gutterX, scale: contentXToScale(layout, gutterX) },
    ];
    for (const { contentX, scale } of cases) {
      const start = {
        x: screenXFromContentX(contentX, camera, viewport),
        y: 300,
      };
      const next = cameraAfterPan(
        lockPointer(start, camera, layout, viewport),
        { x: start.x, y: start.y + 90 },
        camera,
        viewport,
      );
      almostEqual(next.t0, camera.t0 - (90 * scale) / camera.zt, 1e-3);
    }
    const inGutter = contentXToScale(layout, gutterX);
    expect(inGutter).toBeGreaterThan(MONTH_MS);
    expect(inGutter).toBeLessThan(QUARTER_MS);
  });

  it("holds the last pinch zoom while the fingers cross an axis", () => {
    const lock = lockPinch(
      { x: 500, y: 300 },
      { x: 600, y: 400 },
      camera,
      layout,
      viewport,
    );
    const pinched = cameraAfterPinch(
      lock,
      { x: 500, y: 300 },
      { x: 650, y: 450 },
      camera,
      viewport,
    );
    almostEqual(pinched.zs, camera.zs * 1.5, 1e-9);
    almostEqual(pinched.zt, camera.zt * 1.5, 1e-9);

    const crossingX = cameraAfterPinch(
      lock,
      { x: 500, y: 300 },
      { x: 505, y: 450 },
      pinched,
      viewport,
    );
    expect(crossingX.zs).toBe(pinched.zs);
    almostEqual(crossingX.zt, pinched.zt, 1e-9);

    const crossingY = cameraAfterPinch(
      lock,
      { x: 500, y: 300 },
      { x: 650, y: 305 },
      pinched,
      viewport,
    );
    expect(crossingY.zt).toBe(pinched.zt);
    almostEqual(crossingY.zs, pinched.zs, 1e-9);
  });

  it("maps wheel modifiers to pan and cursor zoom", () => {
    const pan = wheelIntent(
      4,
      12,
      { shiftKey: false, ctrlKey: false, metaKey: false },
      { x: 10, y: 10 },
    );
    expect(pan.kind).toBe("pan");
    const horizontal = wheelIntent(
      0,
      18,
      { shiftKey: true, ctrlKey: false, metaKey: false },
      { x: 10, y: 10 },
    );
    expect(horizontal).toEqual({ kind: "pan", dx: 18, dy: 0 });
    const zoom = wheelIntent(
      0,
      -40,
      { shiftKey: false, ctrlKey: true, metaKey: false },
      { x: 200, y: 240 },
    );
    expect(zoom.kind).toBe("zoom");
    if (zoom.kind !== "zoom") {
      throw new Error("expected zoom");
    }
    const zoomed = cameraAfterCursorZoom(
      camera,
      zoom.factor,
      zoom.cursor,
      layout,
      viewport,
    );
    const before = inverseScreen(zoom.cursor, camera, layout, viewport);
    const after = inverseScreen(zoom.cursor, zoomed, layout, viewport);
    almostEqual(after.s, before.s, 1e-4);
    almostEqual(after.t, before.t, 1e-2);
    expect(zoomed.zt).toBeGreaterThan(camera.zt);
    expect(zoomed.zt).toBeLessThan(camera.zt * 4);
  });
});

describe("layout scales", () => {
  it("returns constant scales inside bands", () => {
    const day = layout.bands[0];
    if (day === undefined) {
      throw new Error("missing day band");
    }
    expect(contentXToScale(layout, day.contentLeft + 4)).toBe(DAY_MS);
  });

  it("keeps equal-scale gutters finite", () => {
    const studio = duplicateLayout.bands[0];
    const garden = duplicateLayout.bands[1];
    if (studio === undefined || garden === undefined) {
      throw new Error("missing duplicate week bands");
    }
    const gutter = (studio.contentRight + garden.contentLeft) / 2;
    expect(contentXToScale(duplicateLayout, gutter)).toBe(WEEK_MS);
  });
});

describe("tick rail", () => {
  it("skips the rail on every adjacent track of the same scale", () => {
    const rails = buildScaleLayout([
      { id: "a", scale: "week", order: 0 },
      { id: "b", scale: "week", order: 1 },
      { id: "c", scale: "week", order: 2 },
      { id: "d", scale: "month", order: 3 },
      { id: "e", scale: "week", order: 4 },
    ]).bands.map((band) => band.hasRail);
    expect(rails).toEqual([true, false, false, true, true]);
  });

  it("starts cards clear of the rail on desktop and mobile", () => {
    const cases = [
      { width: 1440, rail: 44 },
      { width: 640, rail: 44 },
      { width: 639, rail: 38 },
    ];
    for (const { width, rail } of cases) {
      const snapshot: CameraSnapshot = {
        ...camera,
        gesture: "idle",
        nowMs: camera.t0,
        viewport: viewportFromSize(width, 800, 36),
      };
      for (const [index, band] of duplicateLayout.bands.entries()) {
        const expectedRail = index === 1 ? 0 : rail;
        expect(railWidth(band, snapshot.viewport)).toBe(expectedRail);
        const rect = cycleScreenRect(
          {
            cycle: "cycle",
            interval: {
              startTime: fixedDateTime(camera.t0, "Europe/Berlin"),
              endTime: fixedDateTime(camera.t0 + DAY_MS, "Europe/Berlin"),
            },
          },
          { cycle: "cycle", track: band.trackId },
          snapshot,
          duplicateLayout,
        );
        if (rect === null) {
          throw new Error("missing card rect");
        }
        const left = screenXFromContentX(
          band.contentLeft,
          snapshot,
          snapshot.viewport,
        );
        const right = screenXFromContentX(
          band.contentRight,
          snapshot,
          snapshot.viewport,
        );
        almostEqual(rect.left, left + expectedRail + 6, 1e-9);
        almostEqual(rect.left + rect.width, right - 6, 1e-9);
      }
    }
  });
});

describe("local ticks", () => {
  it("aligns day ticks to local midnight", () => {
    const sample = Date.parse("2026-12-25T15:04:00+01:00");
    const midnight = startOfTick(sample, "day");
    const local = new Date(midnight);
    expect(local.getHours()).toBe(0);
    expect(local.getMinutes()).toBe(0);
  });

  it("formats compact rail labels", () => {
    const at = (month: number, day: number, hour: number) =>
      new Date(2026, month - 1, day, hour).getTime();
    expect(formatTick(at(12, 25, 6), "sixHour")).toBe("06:00");
    expect(formatTick(at(12, 25, 0), "sixHour")).toBe("25 Dec");
    expect(formatTick(at(9, 25, 0), "day")).toBe("25 Sep");
    expect(formatTick(at(12, 21, 0), "week")).toBe("W52");
    expect(formatTick(new Date(2027, 0, 1).getTime(), "month")).toBe("Jan 27");
  });

  it("numbers ISO weeks across year boundaries", () => {
    const week = (year: number, month: number, day: number) =>
      formatTick(new Date(year, month - 1, day).getTime(), "week");
    expect(week(2026, 12, 28)).toBe("W53");
    expect(week(2027, 1, 4)).toBe("W01");
    expect(week(2024, 12, 30)).toBe("W01");
  });
});
