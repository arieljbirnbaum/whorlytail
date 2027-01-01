import { scaleDurationMs, type TrackScale } from "../domain/scale.ts";
import type { ScaleLayout, TrackBand } from "../projection/types.ts";

export const CHRONOGRAPH_GUTTER = 10;
export const CHRONOGRAPH_RESTING_GUTTER = 6;
export const CHRONOGRAPH_RIBBON_GUTTER = 3;
export const TAPER_RATIO = 0.72;
export const TAPER_MIN_PX = 42;
export const TAPER_MAX_PX = 168;
export const PEEK_SNAP = 0.34;
export const PEEK_PHASE_SPLIT = 0.5;
export const PEEK_PHASE1_GROWTH_PX = 72;
export const PEEK_MAX_VIEWPORT_FRACTION = 0.72;
export const CHRONOGRAPH_LAYOUT_MOBILE_PX = 96;
export const CHRONOGRAPH_LAYOUT_DESKTOP_PX = 248;
export const CHRONOGRAPH_RESTING_MOBILE_PX = 36;
export const CHRONOGRAPH_LEGIBLE_PX = 56;
export const CHRONOGRAPH_RESTING_DESKTOP_PX = 248;
export const CHRONOGRAPH_PEEKED_MOBILE_PX = 320;
export const CHRONOGRAPH_PEEKED_DESKTOP_PX = 720;
const DESKTOP_RESTING_TUBES: readonly number[] = [82, 34, 24, 16, 10];
const MOBILE_RIBBON_TUBES: readonly number[] = [8, 6, 5, 4];

export type ChronographTrack = {
  readonly id: string;
  readonly scale: TrackScale;
  readonly order: number;
};

export type ChronographTrackChoice = ChronographTrack & {
  readonly dimmed: boolean;
  readonly ongoing: boolean;
};

export type ChronographGeometry = {
  readonly layout: ScaleLayout;
  readonly overflowPx: number;
  readonly restingX0: number;
  readonly peekedX0: number;
  readonly spilledScale: TrackScale | null;
  readonly spilledTrackIds: ReadonlySet<string>;
};

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

export function chronographLayoutWidth(mobile: boolean, peek: number): number {
  if (!mobile) {
    return peek > 0
      ? CHRONOGRAPH_PEEKED_DESKTOP_PX
      : CHRONOGRAPH_LAYOUT_DESKTOP_PX;
  }
  return peek > 0
    ? CHRONOGRAPH_PEEKED_MOBILE_PX
    : CHRONOGRAPH_RESTING_MOBILE_PX;
}

function restingTubeWidth(
  distanceFromInnermost: number,
  mobile: boolean,
): number {
  const tubes = mobile ? MOBILE_RIBBON_TUBES : DESKTOP_RESTING_TUBES;
  return tubes[distanceFromInnermost] ?? (mobile ? 4 : 8);
}

function ribbonContentWidth(count: number): number {
  if (count <= 0) {
    return 0;
  }
  let width = (count - 1) * CHRONOGRAPH_RIBBON_GUTTER;
  for (let distance = 0; distance < count; distance += 1) {
    width += restingTubeWidth(distance, true);
  }
  return width;
}

export function selectRestingRibbonTracks(
  tracks: readonly ChronographTrackChoice[],
  hostWidth: number,
): readonly ChronographTrack[] {
  const ranked = tracks
    .filter((track) => track.ongoing)
    .sort((left, right) => {
      if (left.dimmed !== right.dimmed) {
        return left.dimmed ? 1 : -1;
      }
      return right.order - left.order;
    });
  let count = ranked.length;
  while (count > 0 && ribbonContentWidth(count) > hostWidth) {
    count -= 1;
  }
  const chosen = new Set(ranked.slice(0, count).map((track) => track.id));
  return tracks
    .filter((track) => chosen.has(track.id))
    .map((track) => ({
      id: track.id,
      scale: track.scale,
      order: track.order,
    }));
}

export function interpolateScaleLayout(
  from: ScaleLayout,
  to: ScaleLayout,
  progress: number,
): ScaleLayout {
  const amount = Math.min(1, Math.max(0, progress));
  const fromById = new Map(from.bands.map((band) => [band.trackId, band]));
  const bands = to.bands.map((band) => {
    const start = fromById.get(band.trackId) ?? band;
    return {
      trackId: band.trackId,
      scale: band.scale,
      contentLeft:
        start.contentLeft + (band.contentLeft - start.contentLeft) * amount,
      contentRight:
        start.contentRight + (band.contentRight - start.contentRight) * amount,
    };
  });
  const last = bands[bands.length - 1];
  return {
    bands,
    bandWidth: from.bandWidth + (to.bandWidth - from.bandWidth) * amount,
    gutterWidth:
      from.gutterWidth + (to.gutterWidth - from.gutterWidth) * amount,
    contentMin: from.contentMin + (to.contentMin - from.contentMin) * amount,
    contentMax: last === undefined ? to.contentMax : last.contentRight,
  };
}

export function chronographRestingWidth(mobile: boolean): number {
  return mobile
    ? CHRONOGRAPH_RESTING_MOBILE_PX
    : CHRONOGRAPH_RESTING_DESKTOP_PX;
}

export function chronographPeekedWidth(mobile: boolean): number {
  return mobile ? CHRONOGRAPH_PEEKED_MOBILE_PX : CHRONOGRAPH_PEEKED_DESKTOP_PX;
}

export function taperedWidth(
  distanceFromInnermost: number,
  wMax: number,
  wMin: number,
  ratio: number,
): number {
  return Math.max(wMin, wMax * ratio ** distanceFromInnermost);
}

export function taperRatioAtPeek(peek: number): number {
  const progress = clamp01(peek);
  if (progress <= PEEK_PHASE_SPLIT) {
    return TAPER_RATIO;
  }
  const phase = (progress - PEEK_PHASE_SPLIT) / (1 - PEEK_PHASE_SPLIT);
  return TAPER_RATIO + (1 - TAPER_RATIO) * phase;
}

export function chronographHostWidth(
  viewportWidth: number,
  peek: number,
  restingWidth: number,
  peekedWidth: number,
): number {
  const progress = clamp01(peek);
  if (progress <= PEEK_PHASE_SPLIT) {
    const phase = progress / PEEK_PHASE_SPLIT;
    return (
      restingWidth +
      (Math.min(peekedWidth, restingWidth + PEEK_PHASE1_GROWTH_PX) -
        restingWidth) *
        phase
    );
  }
  const phase = (progress - PEEK_PHASE_SPLIT) / (1 - PEEK_PHASE_SPLIT);
  const start = Math.min(peekedWidth, restingWidth + PEEK_PHASE1_GROWTH_PX);
  return (
    start +
    (Math.min(viewportWidth * PEEK_MAX_VIEWPORT_FRACTION, peekedWidth) -
      start) *
      phase
  );
}

export function buildChronographLayout(
  tracks: readonly ChronographTrack[],
  viewportWidth: number,
  peek: number,
  mobile: boolean,
): ChronographGeometry {
  const ordered = [...tracks].sort((left, right) => left.order - right.order);
  const ratio = taperRatioAtPeek(peek);
  const resting = peek === 0;
  const gutter = resting
    ? mobile
      ? CHRONOGRAPH_RIBBON_GUTTER
      : CHRONOGRAPH_RESTING_GUTTER
    : CHRONOGRAPH_GUTTER;
  const wMax = resting ? restingTubeWidth(0, mobile) : TAPER_MAX_PX;
  const wMin = resting
    ? restingTubeWidth(ordered.length - 1, mobile)
    : TAPER_MIN_PX;
  const widths = ordered.map((_, index) =>
    resting
      ? restingTubeWidth(ordered.length - 1 - index, mobile)
      : taperedWidth(ordered.length - 1 - index, wMax, wMin, ratio),
  );
  const bands: TrackBand[] = [];
  let cursor = 0;
  for (const [index, track] of ordered.entries()) {
    const width = widths[index] ?? wMin;
    const contentLeft = cursor;
    const contentRight = cursor + width;
    bands.push({
      trackId: track.id,
      scale: scaleDurationMs(track.scale),
      contentLeft,
      contentRight,
    });
    cursor = contentRight + gutter;
  }
  const last = bands[bands.length - 1];
  const contentMax = last === undefined ? 0 : last.contentRight;
  const layout: ScaleLayout = {
    bands,
    bandWidth: wMax,
    gutterWidth: gutter,
    contentMin: 0,
    contentMax,
  };
  const overflowPx = Math.max(0, contentMax - viewportWidth);
  const restingX0 =
    overflowPx === 0 ? contentMax / 2 : contentMax - viewportWidth / 2;
  const peekedX0 = restingX0;
  const first = ordered[0];
  const spilledScale =
    overflowPx > 8 && first !== undefined ? first.scale : null;
  const visibleLeft = restingX0 - viewportWidth / 2;
  const spilledTrackIds = new Set(
    bands
      .filter((band) => band.contentLeft < visibleLeft)
      .map((band) => band.trackId),
  );
  return {
    layout,
    overflowPx,
    restingX0,
    peekedX0,
    spilledScale,
    spilledTrackIds,
  };
}

export function chronographX0(
  geometry: ChronographGeometry,
  peek: number,
): number {
  const progress = clamp01(peek);
  if (progress <= PEEK_PHASE_SPLIT) {
    const phase = progress / PEEK_PHASE_SPLIT;
    return (
      geometry.restingX0 + (geometry.peekedX0 - geometry.restingX0) * phase
    );
  }
  return geometry.peekedX0;
}

export function peekAfterRelease(peek: number): number {
  return peek >= PEEK_SNAP ? 1 : 0;
}

export function unfinishedOffscreen(
  geometry: ChronographGeometry,
  unfinished: ReadonlySet<string>,
  memberships: readonly { readonly cycle: string; readonly track: string }[],
): boolean {
  if (geometry.spilledTrackIds.size === 0 && geometry.spilledScale === null) {
    return false;
  }
  return memberships.some(
    (entry) =>
      unfinished.has(entry.cycle) && geometry.spilledTrackIds.has(entry.track),
  );
}
