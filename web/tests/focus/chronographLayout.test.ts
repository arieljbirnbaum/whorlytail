import { describe, expect, it } from "vitest";
import type { TrackScale } from "../../src/domain/scale.ts";
import {
  buildChronographLayout,
  chronographX0,
  peekAfterRelease,
  TAPER_MAX_PX,
  TAPER_MIN_PX,
  TAPER_RATIO,
  taperedWidth,
} from "../../src/focus/chronographLayout.ts";

const TRACKS: readonly {
  readonly id: string;
  readonly scale: TrackScale;
  readonly order: number;
}[] = [
  { id: "month", scale: "month", order: 0 },
  { id: "week", scale: "week", order: 1 },
  { id: "day", scale: "day", order: 2 },
];

describe("chronograph taper and peek", () => {
  it("widens the innermost track and tapers coarser tracks leftward", () => {
    expect(taperedWidth(0, TAPER_MAX_PX, TAPER_MIN_PX, TAPER_RATIO)).toBe(
      TAPER_MAX_PX,
    );
    expect(taperedWidth(1, TAPER_MAX_PX, TAPER_MIN_PX, TAPER_RATIO)).toBe(
      TAPER_MAX_PX * TAPER_RATIO,
    );
    const resting = buildChronographLayout(TRACKS, 420, 0, false);
    const widths = resting.layout.bands.map(
      (band) => band.contentRight - band.contentLeft,
    );
    expect(widths[2]).toBeGreaterThan(widths[1] ?? 0);
    expect(widths[1]).toBeGreaterThan(widths[0] ?? 0);
  });

  it("slides overflow in during phase 1 and widens coarse tracks in phase 2", () => {
    const tight = buildChronographLayout(TRACKS, 180, 0, false);
    expect(tight.overflowPx).toBeGreaterThan(0);
    expect(tight.spilledScale).toBe("month");
    expect(chronographX0(tight, 0)).toBe(tight.restingX0);
    expect(chronographX0(tight, 0.5)).toBe(tight.peekedX0);
    const peeked = buildChronographLayout(TRACKS, 180, 1, false);
    const restWidths = tight.layout.bands.map(
      (band) => band.contentRight - band.contentLeft,
    );
    const peekWidths = peeked.layout.bands.map(
      (band) => band.contentRight - band.contentLeft,
    );
    expect(peekWidths[0]).toBeGreaterThan(restWidths[0] ?? 0);
  });

  it("snaps shut below the peek threshold", () => {
    expect(peekAfterRelease(0.2)).toBe(0);
    expect(peekAfterRelease(0.5)).toBe(1);
  });
});
