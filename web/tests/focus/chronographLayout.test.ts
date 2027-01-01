import { describe, expect, it } from "vitest";
import type { TrackScale } from "../../src/domain/scale.ts";
import {
  buildChronographLayout,
  CHRONOGRAPH_PEEKED_DESKTOP_PX,
  CHRONOGRAPH_RESTING_DESKTOP_PX,
  chronographHostWidth,
  chronographX0,
  PEEK_MAX_VIEWPORT_FRACTION,
  PEEK_PHASE1_GROWTH_PX,
  peekAfterRelease,
  selectRestingRibbonTracks,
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
    const resting = buildChronographLayout(TRACKS, 248, 0, false);
    expect(
      resting.layout.bands.map((band) => band.contentRight - band.contentLeft),
    ).toEqual([24, 34, 82]);
    const widths = resting.layout.bands.map(
      (band) => band.contentRight - band.contentLeft,
    );
    expect(widths[2]).toBeGreaterThan(widths[1] ?? 0);
    expect(widths[1]).toBeGreaterThan(widths[0] ?? 0);
  });

  it("keeps the innermost ongoing ribbon tubes that fit at legible widths", () => {
    const chosen = selectRestingRibbonTracks(
      [
        {
          id: "quarter",
          scale: "quarter",
          order: 0,
          dimmed: false,
          ongoing: true,
        },
        {
          id: "month",
          scale: "month",
          order: 1,
          dimmed: false,
          ongoing: true,
        },
        {
          id: "week",
          scale: "week",
          order: 2,
          dimmed: true,
          ongoing: true,
        },
        {
          id: "week-b",
          scale: "week",
          order: 3,
          dimmed: false,
          ongoing: true,
        },
        {
          id: "day",
          scale: "day",
          order: 4,
          dimmed: false,
          ongoing: true,
        },
        {
          id: "idle",
          scale: "day",
          order: 5,
          dimmed: false,
          ongoing: false,
        },
      ],
      36,
    );
    expect(chosen.map((track) => track.id)).toEqual([
      "quarter",
      "month",
      "week-b",
      "day",
    ]);
    const ribbon = buildChronographLayout(chosen, 36, 0, true);
    expect(ribbon.overflowPx).toBe(0);
    expect(
      ribbon.layout.bands.map((band) => band.contentRight - band.contentLeft),
    ).toEqual([4, 5, 6, 8]);
  });

  it("drops the outermost shown track when five ongoing tracks cannot fit", () => {
    const chosen = selectRestingRibbonTracks(
      [
        {
          id: "quarter",
          scale: "quarter",
          order: 0,
          dimmed: false,
          ongoing: true,
        },
        {
          id: "month",
          scale: "month",
          order: 1,
          dimmed: false,
          ongoing: true,
        },
        {
          id: "week",
          scale: "week",
          order: 2,
          dimmed: false,
          ongoing: true,
        },
        {
          id: "week-b",
          scale: "week",
          order: 3,
          dimmed: false,
          ongoing: true,
        },
        {
          id: "day",
          scale: "day",
          order: 4,
          dimmed: false,
          ongoing: true,
        },
      ],
      36,
    );
    expect(chosen.map((track) => track.id)).toEqual([
      "month",
      "week",
      "week-b",
      "day",
    ]);
  });

  it("uses the 4 / 5 / 6 / 8 ribbon widths when four tracks fit", () => {
    const ribbon = buildChronographLayout(
      [
        { id: "month", scale: "month", order: 0 },
        { id: "week", scale: "week", order: 1 },
        { id: "week-b", scale: "week", order: 2 },
        { id: "day", scale: "day", order: 3 },
      ],
      36,
      0,
      true,
    );
    expect(ribbon.overflowPx).toBe(0);
    expect(
      ribbon.layout.bands.map((band) => band.contentRight - band.contentLeft),
    ).toEqual([4, 5, 6, 8]);
  });

  it("slides overflow in during phase 1 and widens coarse tracks in phase 2", () => {
    const tight = buildChronographLayout(TRACKS, 120, 0, false);
    expect(tight.overflowPx).toBeGreaterThan(0);
    expect(tight.spilledScale).toBe("month");
    expect(chronographX0(tight, 0)).toBe(tight.restingX0);
    expect(chronographX0(tight, 0.5)).toBe(tight.peekedX0);
    const peeked = buildChronographLayout(TRACKS, 120, 1, false);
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

  it("grows the host through the named peek phases", () => {
    expect(
      chronographHostWidth(
        1440,
        0,
        CHRONOGRAPH_RESTING_DESKTOP_PX,
        CHRONOGRAPH_PEEKED_DESKTOP_PX,
      ),
    ).toBe(CHRONOGRAPH_RESTING_DESKTOP_PX);
    expect(
      chronographHostWidth(
        1440,
        0.5,
        CHRONOGRAPH_RESTING_DESKTOP_PX,
        CHRONOGRAPH_PEEKED_DESKTOP_PX,
      ),
    ).toBe(CHRONOGRAPH_RESTING_DESKTOP_PX + PEEK_PHASE1_GROWTH_PX);
    expect(
      chronographHostWidth(
        1440,
        1,
        CHRONOGRAPH_RESTING_DESKTOP_PX,
        CHRONOGRAPH_PEEKED_DESKTOP_PX,
      ),
    ).toBe(
      Math.min(
        1440 * PEEK_MAX_VIEWPORT_FRACTION,
        CHRONOGRAPH_PEEKED_DESKTOP_PX,
      ),
    );
  });
});
