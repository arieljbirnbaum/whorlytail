import { describe, expect, it } from "vitest";
import {
  DAY_MS,
  MONTH_MS,
  QUARTER_MS,
  WEEK_MS,
} from "../../src/domain/scale.ts";
import {
  cameraAfterCursorZoom,
  cameraAfterPan,
  cameraAfterPinch,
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
} from "../../src/projection/layout.ts";
import {
  inverseScreen,
  isochroneY,
  projectScreen,
  screenXFromContentX,
  viewportFromSize,
} from "../../src/projection/screen.ts";
import type { Camera } from "../../src/projection/types.ts";

const layout = buildScaleLayout([
  { id: "day", scale: "day", order: 0 },
  { id: "week", scale: "week", order: 1 },
  { id: "month", scale: "month", order: 2 },
  { id: "quarter", scale: "quarter", order: 3 },
]);

const camera: Camera = {
  s0: WEEK_MS,
  t0: 1_000_000,
  zs: 1,
  zt: 0.000002,
};

const viewport = viewportFromSize(1440, 900, 36);

function almostEqual(left: number, right: number, epsilon: number): void {
  expect(Math.abs(left - right)).toBeLessThan(epsilon);
}

describe("idealized projection", () => {
  it("round-trips world points", () => {
    const point = { s: DAY_MS, t: camera.t0 + DAY_MS };
    const screen = idealizedProject(point, camera);
    const back = idealizedInverse(screen, camera);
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
      const xLeft = screenXFromContentX(
        band.contentRight,
        camera,
        layout,
        viewport,
      );
      const xRight = screenXFromContentX(
        next.contentLeft,
        camera,
        layout,
        viewport,
      );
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

describe("gestures", () => {
  it("locks a one-point pan to the world point under the pointer", () => {
    const start = { x: 420, y: 380 };
    const lock = lockPointer(start, camera, layout, viewport);
    const moved = { x: 468, y: 341 };
    const next = cameraAfterPan(lock, moved, camera, layout, viewport);
    const recovered = inverseScreen(moved, next, layout, viewport);
    almostEqual(recovered.s, lock.world.s, 1e-6);
    almostEqual(recovered.t, lock.world.t, 1e-3);
  });

  it("locks a two-point pinch and stays stable on a degenerate axis", () => {
    const first = { x: 400, y: 300 };
    const second = { x: 620, y: 520 };
    const lock = lockPinch(first, second, camera, layout, viewport);
    const next = cameraAfterPinch(
      lock,
      { x: 380, y: 280 },
      { x: 680, y: 580 },
      layout,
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
      layout,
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
      layout,
      viewport,
    );
    almostEqual(afterTall.zs, camera.zs, 1e-12);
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
});
