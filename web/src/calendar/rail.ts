import type { TrackBand, Viewport } from "../projection/types.ts";

const NARROW_VIEWPORT_PX = 640;
const RAIL_WIDTH_PX = 44;
const NARROW_RAIL_WIDTH_PX = 38;

export const CARD_INSET_PX = 6;
export const TICK_NOTCH_PX = 4;
export const TICK_LABEL_GAP_PX = 6;

/** Screen width of a track's tick rail; 0 when it reuses its neighbor's. */
export function railWidth(band: TrackBand, viewport: Viewport): number {
  if (!band.hasRail) {
    return 0;
  }
  return viewport.width < NARROW_VIEWPORT_PX
    ? NARROW_RAIL_WIDTH_PX
    : RAIL_WIDTH_PX;
}
