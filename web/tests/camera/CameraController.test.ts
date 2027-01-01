import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CameraController } from "../../src/camera/CameraController.ts";
import { DAY_MS } from "../../src/domain/scale.ts";
import { buildScaleLayout } from "../../src/projection/layout.ts";

const layout = buildScaleLayout([
  { id: "week", scale: "week", order: 0 },
  { id: "day", scale: "day", order: 1 },
]);
const now = Date.UTC(2026, 11, 27, 7, 2);
const noModifiers = { shiftKey: false, ctrlKey: false, metaKey: false };
const control = { shiftKey: false, ctrlKey: true, metaKey: false };
const shift = { shiftKey: true, ctrlKey: false, metaKey: false };

let frames: (() => void)[] = [];
let clockMs = 0;

beforeEach(() => {
  frames = [];
  clockMs = 0;
  vi.stubGlobal("requestAnimationFrame", (callback: () => void) => {
    frames.push(callback);
    return frames.length;
  });
  vi.stubGlobal("cancelAnimationFrame", () => {
    frames = [];
  });
  vi.spyOn(performance, "now").mockImplementation(() => clockMs);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function runFrames(durationMs: number): void {
  const end = clockMs + durationMs;
  while (clockMs < end) {
    clockMs += 16;
    const due = frames;
    frames = [];
    for (const frame of due) {
      frame();
    }
  }
}

function openCamera(): CameraController {
  const camera = new CameraController(layout, now);
  camera.resize(1440, 852, { left: 0, height: 36 });
  return camera;
}

function latchedCamera(): CameraController {
  const camera = openCamera();
  camera.latchToNow("instant");
  expect(camera.getSnapshot().latch).toBe("latched");
  return camera;
}

function awayCamera(): CameraController {
  const camera = openCamera();
  camera.wheel(0, 4_000, noModifiers, 720, 400, 0);
  expect(camera.getSnapshot().t0).toBeGreaterThan(now + DAY_MS);
  return camera;
}

describe("latching", () => {
  it("starts open and never grabs Now by proximity", () => {
    const camera = openCamera();
    expect(camera.getSnapshot().latch).toBe("open");
    camera.wheel(0, 40, noModifiers, 720, 400, 0);
    camera.wheel(0, -40, noModifiers, 720, 400, 10);
    camera.setNow(now + 5_000);
    expect(camera.getSnapshot().latch).toBe("open");
    expect(camera.getSnapshot().t0).toBeCloseTo(now, 3);
  });

  it("springs to Now, then latches", () => {
    const camera = awayCamera();
    const start = camera.getSnapshot().t0;
    camera.latchToNow("spring");
    expect(camera.getSnapshot().latch).toBe("springing");
    runFrames(64);
    const midway = camera.getSnapshot();
    expect(midway.latch).toBe("springing");
    expect(midway.t0).toBeLessThan(start);
    expect(midway.t0).toBeGreaterThan(now);
    runFrames(1_000);
    expect(camera.getSnapshot().latch).toBe("latched");
    expect(camera.getSnapshot().t0).toBe(now);
  });

  it("lands on the live Now when it moves during the spring", () => {
    const camera = awayCamera();
    camera.latchToNow("spring");
    runFrames(100);
    camera.setNow(now + 1_000);
    runFrames(1_000);
    expect(camera.getSnapshot().t0).toBe(now + 1_000);
  });

  it("jumps straight to latched without motion or distance", () => {
    const reduced = awayCamera();
    reduced.latchToNow("instant");
    expect(reduced.getSnapshot()).toMatchObject({ latch: "latched", t0: now });
    const centered = openCamera();
    centered.latchToNow("spring");
    expect(centered.getSnapshot().latch).toBe("latched");
    expect(frames).toHaveLength(0);
  });

  it("tells latch listeners about changes of state only", () => {
    const camera = awayCamera();
    const seen: string[] = [];
    const unsubscribe = camera.subscribeToLatch(() => {
      seen.push(camera.getSnapshot().latch);
    });
    camera.latchToNow("spring");
    runFrames(1_000);
    camera.setNow(now + 1_000);
    camera.releaseNow();
    expect(seen).toEqual(["springing", "latched", "open"]);
    unsubscribe();
    camera.latchToNow("instant");
    expect(seen).toHaveLength(3);
  });

  it("stays latched when latched again", () => {
    const camera = latchedCamera();
    camera.latchToNow("spring");
    expect(camera.getSnapshot().latch).toBe("latched");
  });

  it("follows live time only while latched", () => {
    const camera = latchedCamera();
    camera.setNow(now + 60_000);
    expect(camera.getSnapshot().t0).toBe(now + 60_000);
    camera.releaseNow();
    camera.setNow(now + 120_000);
    expect(camera.getSnapshot()).toMatchObject({
      latch: "open",
      t0: now + 60_000,
    });
  });

  it("keeps the latch when the chrome changes the viewport", () => {
    const camera = latchedCamera();
    camera.resize(812, 375, { left: 44, height: 26 });
    expect(camera.getSnapshot().latch).toBe("latched");
    expect(camera.getSnapshot().t0).toBe(now);
    expect(camera.getSnapshot().viewport.centerY).toBe(200.5);
  });
});

describe("unlatching by drag", () => {
  it("opens on a vertical drag and keeps the content under the finger", () => {
    const camera = latchedCamera();
    const { zt } = camera.getSnapshot();
    const dayX = 1_000;
    camera.pointerDown(1, dayX, 400);
    camera.pointerMove(1, dayX, 403);
    expect(camera.getSnapshot()).toMatchObject({ latch: "latched", t0: now });
    camera.pointerMove(1, dayX, 407);
    expect(camera.getSnapshot().latch).toBe("open");
    camera.pointerMove(1, dayX, 460);
    expect(camera.getSnapshot().t0).toBeCloseTo(now - (60 * DAY_MS) / zt, 0);
  });

  it("keeps the latch through a horizontal drag that drifts", () => {
    const camera = latchedCamera();
    const { x0, zs } = camera.getSnapshot();
    camera.pointerDown(1, 900, 400);
    for (let step = 1; step <= 100; step += 1) {
      camera.pointerMove(1, 900 - step * 4, 400 + step);
    }
    expect(camera.getSnapshot()).toMatchObject({ latch: "latched", t0: now });
    expect(camera.getSnapshot().x0).toBeCloseTo(x0 + 400 / zs, 6);
  });

  it("opens when a horizontal drag turns vertical", () => {
    const camera = latchedCamera();
    camera.pointerDown(1, 900, 400);
    for (let step = 1; step <= 75; step += 1) {
      camera.pointerMove(1, 900 - step * 4, 400);
    }
    expect(camera.getSnapshot().latch).toBe("latched");
    for (let step = 1; step <= 5; step += 1) {
      camera.pointerMove(1, 600, 400 + step * 4);
    }
    expect(camera.getSnapshot().latch).toBe("open");
  });

  it("keeps Chronograph framing while a diagonal drag moves time", () => {
    const camera = openCamera();
    camera.placeChronograph(12);
    const before = camera.getSnapshot();
    camera.pointerDown(1, 720, 400);
    camera.pointerMove(1, 680, 460);
    camera.pointerUp(1);
    const after = camera.getSnapshot();
    expect(after.x0).toBe(12);
    expect(after.zs).toBe(1);
    expect(after.t0).not.toBe(before.t0);
  });

  it("lets a vertical drag interrupt the spring", () => {
    const camera = awayCamera();
    camera.latchToNow("spring");
    runFrames(48);
    camera.pointerDown(1, 720, 400);
    camera.pointerMove(1, 720, 440);
    const released = camera.getSnapshot();
    expect(released.latch).toBe("open");
    runFrames(500);
    expect(camera.getSnapshot().t0).toBe(released.t0);
  });

  it("releases without moving the view when a drag is under way", () => {
    const camera = latchedCamera();
    camera.pointerDown(1, 900, 400);
    camera.pointerMove(1, 860, 402);
    camera.setNow(now + 60_000);
    camera.releaseNow();
    camera.pointerMove(1, 860, 402);
    expect(camera.getSnapshot().t0).toBeCloseTo(now + 60_000, 3);
  });
});

describe("unlatching by wheel", () => {
  it("opens on a vertical wheel and applies all of it", () => {
    const camera = latchedCamera();
    camera.wheel(0, 2, noModifiers, 1_000, 400, 0);
    camera.wheel(0, 2, noModifiers, 1_000, 400, 16);
    expect(camera.getSnapshot()).toMatchObject({ latch: "latched", t0: now });
    camera.wheel(0, 2, noModifiers, 1_000, 400, 32);
    const { latch, t0, zt } = camera.getSnapshot();
    expect(latch).toBe("open");
    expect(t0).toBeCloseTo(now + (6 * DAY_MS) / zt, 0);
  });

  it("keeps the latch through a drifting swipe and stray nudges", () => {
    const camera = latchedCamera();
    for (let step = 0; step < 60; step += 1) {
      camera.wheel(9, 3, noModifiers, 720, 400, step * 16);
    }
    camera.wheel(0, 5, noModifiers, 720, 400, 5_000);
    camera.wheel(0, 5, noModifiers, 720, 400, 6_000);
    camera.wheel(0, 300, shift, 720, 400, 7_000);
    expect(camera.getSnapshot()).toMatchObject({ latch: "latched", t0: now });
  });
});

describe("zooming while latched", () => {
  it("anchors time at Now and content at the cursor", () => {
    const camera = latchedCamera();
    const before = camera.getSnapshot();
    const cursorX = 1_000;
    camera.wheel(0, -200, control, cursorX, 120, 0);
    const after = camera.getSnapshot();
    expect(after).toMatchObject({ latch: "latched", t0: now });
    expect(after.zt).toBeGreaterThan(before.zt);
    const contentUnderCursor = (view: typeof after) =>
      view.x0 + (cursorX - view.viewport.centerX) / view.zs;
    expect(contentUnderCursor(after)).toBeCloseTo(
      contentUnderCursor(before),
      6,
    );
  });

  it("keeps the latch through a pinch that also moves", () => {
    const camera = latchedCamera();
    const before = camera.getSnapshot();
    camera.pointerDown(1, 600, 300);
    camera.pointerDown(2, 800, 500);
    camera.pointerMove(1, 560, 380);
    camera.pointerMove(2, 860, 680);
    const after = camera.getSnapshot();
    expect(after).toMatchObject({ latch: "latched", t0: now });
    expect(after.zt).toBeCloseTo(before.zt * 1.5, 6);
    camera.pointerUp(2);
    camera.pointerMove(1, 520, 382);
    expect(camera.getSnapshot().latch).toBe("latched");
  });

  it("keeps springing while a zoom is under way", () => {
    const camera = awayCamera();
    camera.latchToNow("spring");
    runFrames(48);
    camera.wheel(0, -40, control, 1_000, 120, 0);
    expect(camera.getSnapshot().latch).toBe("springing");
    runFrames(1_000);
    expect(camera.getSnapshot()).toMatchObject({ latch: "latched", t0: now });
  });
});
