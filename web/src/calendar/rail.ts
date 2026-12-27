import type { Viewport } from "../projection/types.ts";

const NARROW_VIEWPORT_PX = 640;
const RAIL_WIDTH_PX = 44;
const NARROW_RAIL_WIDTH_PX = 38;

export const CARD_INSET_PX = 6;
export const TICK_NOTCH_PX = 4;
export const TICK_LABEL_GAP_PX = 6;

export function railWidth(viewport: Viewport): number {
  return viewport.width < NARROW_VIEWPORT_PX
    ? NARROW_RAIL_WIDTH_PX
    : RAIL_WIDTH_PX;
}
