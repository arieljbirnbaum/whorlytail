import { expect, test } from "vitest";
import { CameraController } from "../../src/camera/CameraController.ts";
import {
  buildScaleLayout,
  contentXToScale,
} from "../../src/projection/layout.ts";
import { isochronePolyline } from "../../src/projection/screen.ts";

const tracks = [
  { id: "a", scale: "quarter", order: 0 },
  { id: "b", scale: "month", order: 1 },
  { id: "c", scale: "week", order: 2 },
  { id: "d", scale: "day", order: 3 },
] as const;

test("hiding tracks keeps remaining widths, time, zoom, and latch", () => {
  const full = buildScaleLayout(tracks);
  const now = Date.UTC(2026, 11, 28, 10);
  const camera = new CameraController(full, now);
  camera.resize(700, 800, { left: 0, height: 36 });
  camera.latchToNow("instant");
  const before = camera.getSnapshot();

  const remaining = buildScaleLayout(tracks.slice(1));
  camera.setLayout(remaining);
  const after = camera.getSnapshot();
  expect(
    remaining.bands.map((band) => band.contentRight - band.contentLeft),
  ).toEqual([252, 252, 252]);
  expect(after.t0).toBe(before.t0);
  expect(after.zs).toBe(before.zs);
  expect(after.zt).toBe(before.zt);
  expect(after.latch).toBe("latched");

  const empty = buildScaleLayout([]);
  camera.setLayout(empty);
  expect(() => contentXToScale(empty, 0)).toThrow(
    "Scale layout has no track bands",
  );
  expect(
    isochronePolyline(now, camera.getSnapshot(), empty, after.viewport),
  ).toEqual([]);
  camera.pointerDown(1, 100, 100);
  camera.pointerUp(1);
  camera.releaseNow();
  camera.latchToNow("spring");
  expect(camera.getSnapshot().latch).toBe("latched");

  camera.setLayout(full);
  expect(Number.isFinite(camera.getSnapshot().x0)).toBe(true);
  camera.dispose();
});
