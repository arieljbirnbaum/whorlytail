import { TRACK_HEADER_HEIGHT } from "../camera/CameraController.ts";
import type { Viewport } from "../projection/types.ts";

/** Matches the pill's height in `index.css`. */
export const NOW_PILL_HEIGHT_PX = 28;

/**
 * Where the pill reads the line, measured from the right edge: the middle of
 * its shortest label. It stays put because a label that changed its own anchor
 * could flip between two formats over a gutter.
 */
export const NOW_PILL_ANCHOR_PX = 60;
const NOW_PILL_MARGIN_PX = 8;

export type NowPillPlacement = {
  readonly top: number;
  readonly direction: "attached" | "up" | "down";
};

/** Rides centered on `nowY` until an edge stops it, then points back to it. */
export function placeNowPill(
  nowY: number,
  pillHeight: number,
  viewport: Viewport,
): NowPillPlacement {
  const highest = TRACK_HEADER_HEIGHT + NOW_PILL_MARGIN_PX;
  const lowest = viewport.height - pillHeight - NOW_PILL_MARGIN_PX;
  const top = nowY - pillHeight / 2;
  if (top < highest) {
    return { top: highest, direction: "up" };
  }
  if (top > lowest) {
    return { top: lowest, direction: "down" };
  }
  return { top, direction: "attached" };
}
