/** `dy` counts only since the pan last made a full stride sideways. */
export type PanTravel = { readonly dx: number; readonly dy: number };

type HeldPan = {
  readonly travel: PanTravel;
  readonly wheeledAtMs: number;
};

export type NowLatch =
  | { readonly kind: "open" }
  | {
      readonly kind: "springing";
      readonly startedAtMs: number;
      readonly startOffsetMs: number;
      readonly pan: HeldPan;
    }
  | { readonly kind: "latched"; readonly pan: HeldPan };

export type LatchMotion = "spring" | "instant";

/** `restOffsetMs` is the distance from `Now` too small to see. */
export type LatchEvent =
  | {
      readonly kind: "activate";
      readonly motion: LatchMotion;
      readonly offsetMs: number;
      readonly restOffsetMs: number;
      readonly timeMs: number;
    }
  | { readonly kind: "escape" }
  | { readonly kind: "dragStart" }
  | { readonly kind: "drag"; readonly dx: number; readonly dy: number }
  | {
      readonly kind: "wheel";
      readonly dx: number;
      readonly dy: number;
      readonly timeMs: number;
    }
  | {
      readonly kind: "springTick";
      readonly restOffsetMs: number;
      readonly timeMs: number;
    };

/** `travel` is how far the camera should pan for the event. */
export type LatchStep = {
  readonly latch: NowLatch;
  readonly travel: PanTravel;
};

export const OPEN_LATCH: NowLatch = { kind: "open" };

const SPRING_RATE_PER_MS = 0.02;
const VERTICAL_PAN_SLOP_PX = 6;
const HORIZONTAL_STRIDE_PX = 16;
/** A pause this long ends one wheel or trackpad pan and starts the next. */
const WHEEL_PAN_GAP_MS = 200;
const NO_TRAVEL: PanTravel = { dx: 0, dy: 0 };
const NO_PAN: HeldPan = {
  travel: NO_TRAVEL,
  wheeledAtMs: Number.NEGATIVE_INFINITY,
};

/** What is left of the distance to `Now`, on a critically damped spring. */
export function springOffset(startOffsetMs: number, elapsedMs: number): number {
  const progress = SPRING_RATE_PER_MS * Math.max(0, elapsedMs);
  return startOffsetMs * (1 + progress) * Math.exp(-progress);
}

/** How far the view stands from `Now`, or null when pans move it freely. */
export function latchOffset(latch: NowLatch, timeMs: number): number | null {
  switch (latch.kind) {
    case "open":
      return null;
    case "springing":
      return springOffset(latch.startOffsetMs, timeMs - latch.startedAtMs);
    case "latched":
      return 0;
  }
}

/**
 * Tells a vertical pan from the drift of a horizontal one. Each sideways stride
 * forgives the drift made along it, so a long drag never adds up to a vertical
 * pan, while turning to vertical is noticed within one stride.
 */
function panHeldLatch(
  latch: Exclude<NowLatch, { readonly kind: "open" }>,
  before: HeldPan,
  dx: number,
  dy: number,
): LatchStep {
  const travel = { dx: before.travel.dx + dx, dy: before.travel.dy + dy };
  const across = Math.abs(travel.dx);
  const along = Math.abs(travel.dy);
  if (along >= VERTICAL_PAN_SLOP_PX && along > across) {
    return { latch: OPEN_LATCH, travel: { dx, dy: travel.dy } };
  }
  const pan = {
    ...before,
    travel: across >= HORIZONTAL_STRIDE_PX ? NO_TRAVEL : travel,
  };
  return { latch: { ...latch, pan }, travel: { dx, dy: 0 } };
}

export function nextLatch(latch: NowLatch, event: LatchEvent): LatchStep {
  const unmoved = { latch, travel: NO_TRAVEL };
  switch (event.kind) {
    case "activate": {
      if (latch.kind !== "open") {
        return unmoved;
      }
      const jumps =
        event.motion === "instant" ||
        Math.abs(event.offsetMs) < event.restOffsetMs;
      return {
        latch: jumps
          ? { kind: "latched", pan: NO_PAN }
          : {
              kind: "springing",
              startedAtMs: event.timeMs,
              startOffsetMs: event.offsetMs,
              pan: NO_PAN,
            },
        travel: NO_TRAVEL,
      };
    }
    case "escape":
      return { latch: OPEN_LATCH, travel: NO_TRAVEL };
    case "dragStart":
      return latch.kind === "open"
        ? unmoved
        : { latch: { ...latch, pan: NO_PAN }, travel: NO_TRAVEL };
    case "drag":
      return latch.kind === "open"
        ? { latch, travel: { dx: event.dx, dy: event.dy } }
        : panHeldLatch(latch, latch.pan, event.dx, event.dy);
    case "wheel": {
      if (latch.kind === "open") {
        return { latch, travel: { dx: event.dx, dy: event.dy } };
      }
      const continues = event.timeMs - latch.pan.wheeledAtMs < WHEEL_PAN_GAP_MS;
      const before = {
        travel: continues ? latch.pan.travel : NO_TRAVEL,
        wheeledAtMs: event.timeMs,
      };
      return panHeldLatch(latch, before, event.dx, event.dy);
    }
    case "springTick": {
      if (latch.kind !== "springing") {
        return unmoved;
      }
      const offset = springOffset(
        latch.startOffsetMs,
        event.timeMs - latch.startedAtMs,
      );
      return Math.abs(offset) < event.restOffsetMs
        ? { latch: { kind: "latched", pan: latch.pan }, travel: NO_TRAVEL }
        : unmoved;
    }
  }
}
