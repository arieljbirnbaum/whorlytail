import {
  COLUMN_GAP,
  type PixiContainer,
  type PixiModule,
} from "./board-paint-helpers.ts";
import type { CalendarHitLayout } from "./calendar-hits.ts";
import { instantToY } from "./projection.ts";

export type CalendarOverlay = {
  readonly highlightCycle: string | null;
  readonly tension: boolean;
  readonly trayDrop: boolean;
  readonly preview: {
    readonly track: string;
    readonly startMs: number;
    readonly endMs: number;
    readonly constrained: boolean;
  } | null;
  readonly tooltip: {
    readonly x: number;
    readonly y: number;
    readonly text: string;
  } | null;
  readonly ghost: {
    readonly title: string;
    readonly x: number;
    readonly y: number;
  } | null;
  readonly insertionTitle: string | null;
};

export const EMPTY_CALENDAR_OVERLAY: CalendarOverlay = {
  highlightCycle: null,
  tension: false,
  trayDrop: false,
  preview: null,
  tooltip: null,
  ghost: null,
  insertionTitle: null,
};

export const GHOST_CHIP_PAD_X = 8;
export const GHOST_CHIP_HEIGHT = 28;
export const GHOST_CHIP_MAX_WIDTH = 220;
export const GHOST_CHIP_MIN_WIDTH = 48;

export function ghostChipWidth(input: {
  readonly titleWidth: number;
  readonly maxWidth: number;
}): number {
  const padded = Math.ceil(input.titleWidth) + GHOST_CHIP_PAD_X * 2;
  const limit = Math.max(GHOST_CHIP_MIN_WIDTH, input.maxWidth);
  return Math.min(limit, Math.max(GHOST_CHIP_MIN_WIDTH, padded));
}

export function fitGhostTitle(input: {
  readonly title: string;
  readonly maxTextWidth: number;
  readonly measure: (text: string) => number;
}): string {
  if (input.measure(input.title) <= input.maxTextWidth) return input.title;
  let low = 0;
  let high = input.title.length;
  let fitted = "…";
  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    const candidate = `${input.title.slice(0, mid)}…`;
    if (input.measure(candidate) <= input.maxTextWidth) {
      fitted = candidate;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  return fitted;
}

export function calendarOverlayIsEmpty(overlay: CalendarOverlay): boolean {
  return (
    overlay.highlightCycle === null &&
    overlay.tension === false &&
    overlay.trayDrop === false &&
    overlay.preview === null &&
    overlay.tooltip === null &&
    overlay.ghost === null &&
    overlay.insertionTitle === null
  );
}

export function paintCalendarOverlay(input: {
  readonly pixi: PixiModule;
  readonly world: PixiContainer;
  readonly layout: CalendarHitLayout;
  readonly overlay: CalendarOverlay;
  readonly marigold: number;
  readonly urgency: number;
  readonly surface: number;
  readonly ink: number;
  readonly width: number;
}): void {
  const layer = new input.pixi.Container();
  const mask = new input.pixi.Graphics()
    .rect(0, input.layout.calendarTop, input.width, input.layout.calendarHeight)
    .fill({ color: 0xffffff });
  layer.addChild(mask);
  layer.mask = mask;
  input.world.addChild(layer);

  const highlight = input.overlay.highlightCycle;
  if (highlight !== null) {
    const hit = input.layout.cycleHits.find((row) => row.cycle === highlight);
    if (hit !== undefined) {
      const color = input.overlay.tension ? input.urgency : input.marigold;
      const wash = new input.pixi.Graphics()
        .roundRect(hit.x, hit.y, hit.width, hit.height, 6)
        .fill({ color, alpha: input.overlay.tension ? 0.16 : 0.18 })
        .stroke({ width: 2.5, color, alpha: 0.92 });
      layer.addChild(wash);
      if (input.overlay.insertionTitle !== null) {
        const preview = new input.pixi.Text({
          text: input.overlay.insertionTitle,
          style: {
            fontFamily: "Nunito, sans-serif",
            fontSize: 12,
            fill: input.ink,
          },
        });
        preview.x = hit.x + 12;
        preview.y = hit.y + hit.height - 22;
        layer.addChild(preview);
      }
    }
  }

  const preview = input.overlay.preview;
  if (preview !== null) {
    const column = input.layout.columns.find(
      (row) => row.track === preview.track,
    );
    if (column !== undefined) {
      const colInner = Math.max(24, column.width - COLUMN_GAP);
      const y0 = instantToY({
        instantMs: preview.startMs,
        viewedInstantMs: input.layout.camera.viewedInstantMs,
        alignY: input.layout.alignY,
        pxPerMs: column.scale.pxPerMs,
      });
      const y1 = instantToY({
        instantMs: preview.endMs,
        viewedInstantMs: input.layout.camera.viewedInstantMs,
        alignY: input.layout.alignY,
        pxPerMs: column.scale.pxPerMs,
      });
      const top = Math.min(y0, y1);
      const height = Math.max(14, Math.abs(y1 - y0));
      const color = preview.constrained ? input.urgency : input.marigold;
      const ghost = new input.pixi.Graphics()
        .roundRect(column.x + 10, top, colInner - 20, height, 6)
        .fill({ color, alpha: 0.14 })
        .stroke({
          width: 2,
          color,
          alpha: 0.9,
        });
      layer.addChild(ghost);
    }
  }

  const tooltip = input.overlay.tooltip;
  if (tooltip !== null) {
    const label = new input.pixi.Text({
      text: tooltip.text,
      style: {
        fontFamily: "Nunito, sans-serif",
        fontSize: 12,
        fontWeight: "700",
        fill: input.ink,
      },
    });
    const pad = 6;
    const boxX = Math.min(
      input.width - label.width - pad * 2 - 8,
      Math.max(8, tooltip.x + 12),
    );
    const boxY = Math.max(8, tooltip.y - 28);
    const backing = new input.pixi.Graphics()
      .roundRect(boxX, boxY, label.width + pad * 2, 22, 5)
      .fill({ color: input.surface, alpha: 0.96 })
      .stroke({ width: 1, color: input.marigold, alpha: 0.7 });
    label.x = boxX + pad;
    label.y = boxY + 3;
    layer.addChild(backing);
    layer.addChild(label);
  }

  const ghost = input.overlay.ghost;
  if (ghost !== null) {
    const title = new input.pixi.Text({
      text: ghost.title,
      style: {
        fontFamily: "Nunito, sans-serif",
        fontSize: 12,
        fill: input.ink,
      },
    });
    const maxWidth = Math.min(
      GHOST_CHIP_MAX_WIDTH,
      Math.max(GHOST_CHIP_MIN_WIDTH, input.width - 16),
    );
    title.text = fitGhostTitle({
      title: ghost.title,
      maxTextWidth: Math.max(8, maxWidth - GHOST_CHIP_PAD_X * 2),
      measure: (text) => {
        title.text = text;
        return title.width;
      },
    });
    const chipWidth = ghostChipWidth({
      titleWidth: title.width,
      maxWidth,
    });
    const chip = new input.pixi.Graphics()
      .roundRect(ghost.x + 10, ghost.y + 8, chipWidth, GHOST_CHIP_HEIGHT, 4)
      .fill({ color: input.surface, alpha: 0.94 })
      .stroke({ width: 1.5, color: input.marigold, alpha: 0.85 });
    title.x = ghost.x + 10 + GHOST_CHIP_PAD_X;
    title.y = ghost.y + 14;
    input.world.addChild(chip);
    input.world.addChild(title);
  }
}
