import { chronometerWells } from "../domain/focus.ts";
import { type BoardPaintInput, planTintAt } from "./board-paint-helpers.ts";

type PixiModule = typeof import("pixi.js");
type Container = InstanceType<PixiModule["Container"]>;

export function paintChronometerLayer(input: {
  readonly pixi: PixiModule;
  readonly world: Container;
  readonly paint: BoardPaintInput;
  readonly width: number;
  readonly height: number;
  readonly marigold: number;
  readonly quiet: number;
}): void {
  const { pixi, world, paint, width, height, marigold, quiet } = input;

  const wells = chronometerWells({
    tracks: paint.tracks,
    nowMs: paint.nowMs,
  });
  if (wells.length === 0) {
    const label = new pixi.Text({
      text: "—",
      style: {
        fontFamily: "Nunito, sans-serif",
        fontSize: 11,
        fill: quiet,
      },
    });
    label.x = 6;
    label.y = 8;
    world.addChild(label);
    return;
  }

  const caption = 26;
  const pad = 6;
  const gap = 4;
  const innerWidth = Math.max(8, width - pad * 2);
  const wellHeight = Math.max(
    28,
    (height - caption - pad * 2 - gap * Math.max(0, wells.length - 1)) /
      Math.max(1, wells.length),
  );

  for (const [index, well] of wells.entries()) {
    const y = caption + pad + index * (wellHeight + gap);
    const tint = planTintAt(index);
    const frame = new pixi.Graphics()
      .roundRect(pad, y, innerWidth, wellHeight, 4)
      .fill({ color: tint, alpha: 0.14 });
    world.addChild(frame);

    if (well.elapsedFraction !== null) {
      const fillHeight = Math.max(2, wellHeight * well.elapsedFraction);
      const fill = new pixi.Graphics()
        .roundRect(pad, y + wellHeight - fillHeight, innerWidth, fillHeight, 4)
        .fill({ color: marigold, alpha: 0.85 });
      world.addChild(fill);
    }

    const nowY = y + wellHeight / 2;
    const mark = new pixi.Graphics()
      .rect(pad + 1, nowY - 1, Math.max(4, innerWidth - 2), 2)
      .fill({ color: marigold });
    world.addChild(mark);

    if (innerWidth >= 24) {
      const indexLabel = new pixi.Text({
        text: String(index + 1),
        style: {
          fontFamily: "Nunito, sans-serif",
          fontSize: 11,
          fontWeight: "700",
          fill: quiet,
        },
      });
      indexLabel.x = pad + 4;
      indexLabel.y = y + 3;
      world.addChild(indexLabel);
    }
  }
}
