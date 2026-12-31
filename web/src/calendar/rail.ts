import { GUTTER_WIDTH } from "../projection/layout.ts";
import type { Viewport } from "../projection/types.ts";

const NARROW_VIEWPORT_PX = 640;
const RAIL_WIDTH_PX = 44;
const NARROW_RAIL_WIDTH_PX = 38;

export const CARD_INSET_PX = 6;
export const CHRONOGRAPH_RAIL_PX = 0;
export const CHRONOGRAPH_CARD_INSET_PX = 1;
export const CHRONOGRAPH_MIN_CARD_PX = 2;
export const TICK_NOTCH_PX = 4;
export const TICK_PILL_HEIGHT_PX = 17;
const TICK_PILL_GAP_PX = 3;

/** Closest two labeled ticks on one track may sit without their pills touching. */
export const MIN_TICK_SPACING_PX = TICK_PILL_HEIGHT_PX + TICK_PILL_GAP_PX;

/**
 * Wide labels reach left across the gutter as far as the neighbor's cards. The
 * gutter narrows with horizontal zoom, so the rail takes up what it loses.
 */
export function railWidth(
  viewport: Viewport,
  scaleZoom: number,
  widestPillPx: number,
): number {
  const base =
    viewport.width < NARROW_VIEWPORT_PX ? NARROW_RAIL_WIDTH_PX : RAIL_WIDTH_PX;
  const roomBesideRail = GUTTER_WIDTH * scaleZoom + CARD_INSET_PX;
  return Math.max(base, widestPillPx + TICK_NOTCH_PX - roomBesideRail);
}
