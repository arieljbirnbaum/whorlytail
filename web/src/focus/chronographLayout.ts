import { scaleDurationMs, type TrackScale } from "../domain/scale.ts";
import type { ScaleLayout, TrackBand } from "../projection/types.ts";

export const CHRONOGRAPH_GUTTER = 10;
export const TAPER_RATIO = 0.72;
export const TAPER_MIN_PX = 42;
export const TAPER_MAX_PX = 168;
export const PEEK_SNAP = 0.34;
export const PEEK_PHASE_SPLIT = 0.5;

export type ChronographTrack = {
  readonly id: string;
  readonly scale: TrackScale;
  readonly order: number;
};

export type ChronographGeometry = {
  readonly layout: ScaleLayout;
  readonly overflowPx: number;
  readonly restingX0: number;
  readonly peekedX0: number;
  readonly spilledScale: TrackScale | null;
};

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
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
      (Math.min(peekedWidth, restingWidth + 72) - restingWidth) * phase
    );
  }
  const phase = (progress - PEEK_PHASE_SPLIT) / (1 - PEEK_PHASE_SPLIT);
  const start = Math.min(peekedWidth, restingWidth + 72);
  return start + (Math.min(viewportWidth * 0.72, peekedWidth) - start) * phase;
}

export function buildChronographLayout(
  tracks: readonly ChronographTrack[],
  viewportWidth: number,
  peek: number,
  mobile: boolean,
): ChronographGeometry {
  const ordered = [...tracks].sort((left, right) => left.order - right.order);
  const ratio = taperRatioAtPeek(peek);
  const wMax = mobile
    ? Math.max(TAPER_MIN_PX + 18, Math.min(96, viewportWidth - 16))
    : TAPER_MAX_PX;
  const wMin = mobile ? 28 : TAPER_MIN_PX;
  const widths = ordered.map((_, index) =>
    taperedWidth(ordered.length - 1 - index, wMax, wMin, ratio),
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
    cursor = contentRight + CHRONOGRAPH_GUTTER;
  }
  const last = bands[bands.length - 1];
  const contentMax = last === undefined ? 0 : last.contentRight;
  const layout: ScaleLayout = {
    bands,
    bandWidth: wMax,
    gutterWidth: CHRONOGRAPH_GUTTER,
    contentMin: 0,
    contentMax,
  };
  const overflowPx = Math.max(0, contentMax - viewportWidth);
  const restingX0 =
    overflowPx === 0 ? contentMax / 2 : contentMax - viewportWidth / 2;
  const peekedX0 = contentMax / 2;
  const first = ordered[0];
  const spilledScale =
    overflowPx > 8 && first !== undefined ? first.scale : null;
  return { layout, overflowPx, restingX0, peekedX0, spilledScale };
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
