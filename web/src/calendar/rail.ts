import { GUTTER_WIDTH } from "../projection/layout.ts";
import type { Viewport } from "../projection/types.ts";

const NARROW_VIEWPORT_PX = 640;
const RAIL_WIDTH_PX = 44;
const NARROW_RAIL_WIDTH_PX = 38;

export const CARD_INSET_PX = 6;
export const TICK_NOTCH_PX = 4;
export const TICK_PILL_HEIGHT_PX = 17;
const TICK_PILL_GAP_PX = 3;
/** `W01 2027`, the widest label, measured across browser engines. */
const WIDEST_TICK_PILL_PX = 68;

/** Closest two labeled ticks on one track may sit without their pills touching. */
export const MIN_TICK_SPACING_PX = TICK_PILL_HEIGHT_PX + TICK_PILL_GAP_PX;

/**
 * Wide labels reach left across the gutter as far as the neighbor's cards. The
 * gutter narrows with horizontal zoom, so the rail takes up what it loses.
 */
export function railWidth(viewport: Viewport, scaleZoom: number): number {
  const base =
    viewport.width < NARROW_VIEWPORT_PX ? NARROW_RAIL_WIDTH_PX : RAIL_WIDTH_PX;
  const roomBesideRail = GUTTER_WIDTH * scaleZoom + CARD_INSET_PX;
  return Math.max(base, WIDEST_TICK_PILL_PX + TICK_NOTCH_PX - roomBesideRail);
}
