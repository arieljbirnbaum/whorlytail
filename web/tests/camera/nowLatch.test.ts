import { describe, expect, it } from "vitest";
import {
  type LatchEvent,
  latchOffset,
  type NowLatch,
  nextLatch,
  OPEN_LATCH,
  springOffset,
} from "../../src/camera/nowLatch.ts";

function activate(
  motion: "spring" | "instant",
  offsetMs: number,
  timeMs: number,
): LatchEvent {
  return { kind: "activate", motion, offsetMs, restOffsetMs: 10, timeMs };
}

function latchAfter(latch: NowLatch, events: readonly LatchEvent[]): NowLatch {
  return events.reduce(
    (current, event) => nextLatch(current, event).latch,
    latch,
  );
}

const latched = latchAfter(OPEN_LATCH, [activate("instant", 500, 0)]);
const springing = latchAfter(OPEN_LATCH, [activate("spring", 5_000, 100)]);

function drags(count: number, dx: number, dy: number): LatchEvent[] {
  return Array.from({ length: count }, () => ({ kind: "drag", dx, dy }));
}

describe("activating", () => {
  it("springs from a distance", () => {
    expect(springing).toMatchObject({
      kind: "springing",
      startedAtMs: 100,
      startOffsetMs: 5_000,
    });
  });

  it("latches at once without motion or distance", () => {
    expect(latched.kind).toBe("latched");
    expect(latchAfter(OPEN_LATCH, [activate("spring", -9, 0)]).kind).toBe(
      "latched",
    );
  });

  it("changes nothing while already held", () => {
    for (const held of [springing, latched]) {
      expect(nextLatch(held, activate("instant", 9_000, 900)).latch).toBe(held);
    }
  });
});

describe("springing", () => {
  it("latches once the rest of the way is too small to see", () => {
    const tick = (timeMs: number): LatchEvent => ({
      kind: "springTick",
      restOffsetMs: 10,
      timeMs,
    });
    expect(latchAfter(springing, [tick(200)]).kind).toBe("springing");
    expect(latchAfter(springing, [tick(1_100)]).kind).toBe("latched");
    expect(latchAfter(OPEN_LATCH, [tick(1_100)]).kind).toBe("open");
    expect(latchAfter(latched, [tick(0)])).toBe(latched);
  });

  it("holds the view at its offset", () => {
    expect(latchOffset(springing, 100)).toBe(5_000);
    expect(latchOffset(springing, 200)).toBe(springOffset(5_000, 100));
    expect(latchOffset(latched, 200)).toBe(0);
    expect(latchOffset(OPEN_LATCH, 200)).toBeNull();
  });

  it("settles without overshooting", () => {
    let previous = springOffset(1_000, 0);
    expect(previous).toBe(1_000);
    for (let elapsed = 10; elapsed <= 1_000; elapsed += 10) {
      const offset = springOffset(1_000, elapsed);
      expect(offset).toBeGreaterThan(0);
      expect(offset).toBeLessThan(previous);
      previous = offset;
    }
    expect(springOffset(1_000, -5)).toBe(1_000);
  });
});

describe("releasing", () => {
  it("opens on escape from every state", () => {
    for (const latch of [OPEN_LATCH, springing, latched]) {
      expect(latchAfter(latch, [{ kind: "escape" }]).kind).toBe("open");
    }
  });

  it.each([springing, latched])(
    "opens from $kind on a vertical drag",
    (held) => {
      expect(latchAfter(held, drags(1, 0, 5)).kind).toBe(held.kind);
      expect(latchAfter(held, drags(1, 0, -6)).kind).toBe("open");
      expect(latchAfter(held, drags(1, 8, 8)).kind).toBe(held.kind);
    },
  );

  it("hands back the vertical travel that was held", () => {
    const [first, second] = drags(2, 1, 4);
    if (first === undefined || second === undefined) {
      throw new Error("missing drags");
    }
    const held = nextLatch(latched, first);
    expect(held.travel).toEqual({ dx: 1, dy: 0 });
    expect(nextLatch(held.latch, second)).toEqual({
      latch: OPEN_LATCH,
      travel: { dx: 1, dy: 8 },
    });
  });

  it("forgives drift on every sideways stride", () => {
    expect(latchAfter(latched, drags(200, 4, 1)).kind).toBe("latched");
    const turned = [...drags(75, 4, 0), ...drags(5, 0, 4)];
    expect(latchAfter(latched, turned).kind).toBe("open");
  });

  it("starts each drag from nothing", () => {
    const nudges: LatchEvent[] = [
      { kind: "dragStart" },
      ...drags(1, 0, 5),
      { kind: "dragStart" },
      ...drags(1, 0, 5),
    ];
    expect(latchAfter(latched, nudges).kind).toBe("latched");
  });

  it("adds up a wheel pan until it pauses", () => {
    const wheel = (timeMs: number): LatchEvent => ({
      kind: "wheel",
      dx: 0,
      dy: 4,
      timeMs,
    });
    expect(latchAfter(latched, [wheel(0), wheel(199)]).kind).toBe("open");
    expect(latchAfter(latched, [wheel(0), wheel(200)]).kind).toBe("latched");
  });

  it("passes pans through while open", () => {
    expect(
      nextLatch(OPEN_LATCH, { kind: "drag", dx: 3, dy: 2 }).travel,
    ).toEqual({ dx: 3, dy: 2 });
    expect(
      nextLatch(OPEN_LATCH, { kind: "wheel", dx: 3, dy: 2, timeMs: 0 }).travel,
    ).toEqual({ dx: 3, dy: 2 });
  });
});
