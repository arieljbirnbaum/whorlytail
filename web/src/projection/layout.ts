import { scaleDurationMs, type TrackScale } from "../domain/scale.ts";
import type { ScaleLayout, TrackBand } from "./types.ts";

export const BAND_WIDTH = 168;
export const GUTTER_WIDTH = 28;

export type LayoutTrack = {
  readonly id: string;
  readonly scale: TrackScale;
  readonly order: number;
};

function requireBand(layout: ScaleLayout, index: number): TrackBand {
  const band = layout.bands[index];
  if (band === undefined) {
    throw new Error(`Missing track band ${String(index)}`);
  }
  return band;
}

export function buildScaleLayout(tracks: readonly LayoutTrack[]): ScaleLayout {
  const ordered = [...tracks].sort((left, right) => left.order - right.order);
  const bands: TrackBand[] = [];
  let cursor = 0;
  for (const track of ordered) {
    const contentLeft = cursor;
    const contentRight = cursor + BAND_WIDTH;
    const scale = scaleDurationMs(track.scale);
    const previous = bands[bands.length - 1];
    bands.push({
      trackId: track.id,
      scale,
      contentLeft,
      contentRight,
      hasRail: previous === undefined || previous.scale !== scale,
    });
    cursor = contentRight + GUTTER_WIDTH;
  }
  const last = bands[bands.length - 1];
  const contentMax = last === undefined ? 0 : last.contentRight;
  return {
    bands,
    bandWidth: BAND_WIDTH,
    gutterWidth: GUTTER_WIDTH,
    contentMin: 0,
    contentMax,
  };
}

/**
 * Gutters interpolate `1 / scale` linearly, so `y = (zt / s) * (t - t0)` is
 * linear in x there and an isochrone crosses a gutter as a straight segment.
 */
export function contentXToScale(layout: ScaleLayout, contentX: number): number {
  if (layout.bands.length === 0) {
    throw new Error("Scale layout has no track bands");
  }
  const first = requireBand(layout, 0);
  if (contentX <= first.contentLeft) {
    return first.scale;
  }
  const last = requireBand(layout, layout.bands.length - 1);
  if (contentX >= last.contentRight) {
    return last.scale;
  }
  for (let index = 0; index < layout.bands.length; index += 1) {
    const band = requireBand(layout, index);
    if (contentX >= band.contentLeft && contentX <= band.contentRight) {
      return band.scale;
    }
    const next = layout.bands[index + 1];
    if (next === undefined) {
      continue;
    }
    if (contentX > band.contentRight && contentX < next.contentLeft) {
      if (band.scale === next.scale) {
        return band.scale;
      }
      const span = next.contentLeft - band.contentRight;
      const fraction = (contentX - band.contentRight) / span;
      return 1 / ((1 - fraction) / band.scale + fraction / next.scale);
    }
  }
  return last.scale;
}

export function scaleToContentX(layout: ScaleLayout, scale: number): number {
  if (layout.bands.length === 0) {
    throw new Error("Scale layout has no track bands");
  }
  const first = requireBand(layout, 0);
  const last = requireBand(layout, layout.bands.length - 1);
  if (scale <= first.scale) {
    return (first.contentLeft + first.contentRight) / 2;
  }
  if (scale >= last.scale) {
    return (last.contentLeft + last.contentRight) / 2;
  }
  for (let index = 0; index < layout.bands.length; index += 1) {
    const band = requireBand(layout, index);
    if (scale === band.scale) {
      return (band.contentLeft + band.contentRight) / 2;
    }
    const next = layout.bands[index + 1];
    if (next === undefined) {
      continue;
    }
    if (band.scale === next.scale) {
      continue;
    }
    const low = Math.min(band.scale, next.scale);
    const high = Math.max(band.scale, next.scale);
    if (scale > low && scale < high) {
      const span = 1 / next.scale - 1 / band.scale;
      const fraction = (1 / scale - 1 / band.scale) / span;
      return (
        band.contentRight + fraction * (next.contentLeft - band.contentRight)
      );
    }
  }
  return (last.contentLeft + last.contentRight) / 2;
}

export function bandForTrack(layout: ScaleLayout, trackId: string): TrackBand {
  for (const band of layout.bands) {
    if (band.trackId === trackId) {
      return band;
    }
  }
  throw new Error(`Unknown track ${trackId}`);
}
