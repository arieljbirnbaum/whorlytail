import type { IntentBus } from "../intent/bus.ts";
import { goalTitleIsUntitled, goalTitleLabel } from "../ui/labels.ts";
import {
  type BoardPaintInput,
  charsForWidth,
  type PixiContainer,
  type PixiModule,
  truncate,
} from "./board-paint-helpers.ts";
import {
  clampTrayScrollY,
  componentScrollCues,
  matchingGoalIds,
  stackComponents,
  TRAY_HANDLE_CONTENT_INSET,
  TRAY_HANDLE_INSET,
  TRAY_HANDLE_THICKNESS,
  TRAY_PAD,
  type TrayGraphLayout,
  type TrayNodeRect,
  trayContentHeight,
} from "./tray-layout.ts";

type Container = PixiContainer;

export function paintTrayLayer(input: {
  readonly trayDock: "top" | "bottom";
  readonly trayScrollY: number;
  readonly componentScrollX: ReadonlyMap<string, number>;
  readonly collapsed: boolean;
  readonly bus: IntentBus;
  readonly pixi: PixiModule;
  readonly world: Container;
  readonly paint: BoardPaintInput;
  readonly width: number;
  readonly trayTop: number;
  readonly trayHeight: number;
  readonly ink: number;
  readonly marigold: number;
  readonly quiet: number;
  readonly surface: number;
  readonly didDrag: () => boolean;
  readonly layout: TrayGraphLayout;
}): {
  readonly trayScrollY: number;
  readonly lastTrayLayout: TrayGraphLayout;
  readonly goalHits: readonly {
    readonly goal: string;
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  }[];
} {
  const {
    trayDock,
    pixi,
    world,
    paint,
    width,
    trayTop,
    trayHeight,
    ink,
    marigold,
    quiet,
    surface,
    didDrag,
    bus,
  } = input;

  const layout = input.layout;
  const trayScrollY = clampTrayScrollY({
    scrollY: input.trayScrollY,
    contentHeight: trayContentHeight({
      components: layout.components,
      trayWidth: width,
    }),
    trayHeight,
  });

  const bg = new pixi.Graphics()
    .rect(0, trayTop, width, trayHeight)
    .fill({ color: surface, alpha: 0.94 });
  world.addChild(bg);

  const rimY = trayDock === "bottom" ? trayTop : trayTop + trayHeight - 1;
  const rim = new pixi.Graphics()
    .rect(0, rimY, width, 1)
    .fill({ color: ink, alpha: 0.12 });
  world.addChild(rim);

  const handleY =
    trayDock === "bottom"
      ? trayTop + TRAY_HANDLE_INSET
      : trayTop + trayHeight - TRAY_HANDLE_INSET - TRAY_HANDLE_THICKNESS;
  const handle = new pixi.Graphics()
    .roundRect(width / 2 - 28, handleY, 56, TRAY_HANDLE_THICKNESS, 4)
    .fill({ color: quiet, alpha: 0.55 });
  handle.eventMode = "none";
  world.addChild(handle);

  if (input.collapsed) {
    return { trayScrollY, lastTrayLayout: layout, goalHits: [] };
  }

  const matches = new Set(
    matchingGoalIds({
      goals: paint.goals,
      schedule: paint.schedule,
      query: paint.searchQuery,
    }),
  );

  if (layout.components.length === 0) {
    const empty = new pixi.Text({
      text: "No goals yet — use + to add one.",
      style: {
        fontFamily: "Nunito, sans-serif",
        fontSize: 13,
        fill: quiet,
      },
    });
    empty.x = TRAY_PAD;
    empty.y =
      trayDock === "bottom"
        ? trayTop + TRAY_HANDLE_CONTENT_INSET + 8
        : trayTop + trayHeight - TRAY_HANDLE_CONTENT_INSET - 16;
    world.addChild(empty);
    return { trayScrollY, lastTrayLayout: layout, goalHits: [] };
  }

  const clip = new pixi.Container();
  clip.x = 0;
  clip.y = trayTop;
  const mask = new pixi.Graphics()
    .rect(0, 0, width, trayHeight)
    .fill({ color: 0xffffff });
  clip.addChild(mask);
  clip.mask = mask;
  world.addChild(clip);

  const rects = stackComponents({
    components: layout.components,
    dock: trayDock,
    trayTop: 0,
    trayHeight,
    scrollY: trayScrollY,
    scrollXByComponent: input.componentScrollX,
    trayWidth: width,
  });
  const rectByGoal = new Map(rects.map((rect) => [rect.goal, rect]));
  const parentByChild = new Map(
    paint.parents.map((link) => [link.child, link.parent]),
  );

  for (const component of layout.components) {
    if (component.levelCount < 2) continue;
    for (let level = 0; level < component.levelCount - 1; level += 1) {
      const leftNodes = component.nodes.filter((node) => node.level === level);
      const rightNodes = component.nodes.filter(
        (node) => node.level === level + 1,
      );
      for (const child of rightNodes) {
        const parentId = parentByChild.get(child.goal);
        if (parentId === undefined) continue;
        if (!leftNodes.some((node) => node.goal === parentId)) continue;
        const from = rectByGoal.get(parentId);
        const to = rectByGoal.get(child.goal);
        if (from === undefined || to === undefined) continue;
        const stem = new pixi.Graphics()
          .moveTo(from.x + from.width, from.y + from.height / 2)
          .lineTo(to.x, to.y + to.height / 2)
          .stroke({ width: 1.5, color: quiet, alpha: 0.35 });
        clip.addChild(stem);
      }
    }
  }

  for (const edge of paint.blocks) {
    const impliedByParent = paint.parents.some(
      (link) =>
        (link.parent === edge.blocker && link.child === edge.blocked) ||
        (link.parent === edge.blocked && link.child === edge.blocker),
    );
    if (impliedByParent) continue;
    const from = rectByGoal.get(edge.blocker);
    const to = rectByGoal.get(edge.blocked);
    if (from === undefined || to === undefined) continue;
    paintBlocksArrow({
      pixi,
      clip,
      from,
      to,
      ink,
    });
  }

  for (const rect of rects) {
    if (rect.y + rect.height < 0 || rect.y > trayHeight) continue;
    const record = paint.goals.get(rect.goal);
    const untitled = record === undefined || goalTitleIsUntitled(record.title);
    const title =
      record === undefined ? goalTitleLabel("") : goalTitleLabel(record.title);
    const isFocus = paint.searchFocusGoal === rect.goal;
    const isMatch = matches.has(rect.goal);
    const isSelected = paint.selectedGoal === rect.goal;
    const strokeColor = isFocus || isSelected ? marigold : ink;
    const strokeAlpha = isFocus ? 0.95 : isMatch ? 0.7 : isSelected ? 0.8 : 0.2;
    const chip = new pixi.Graphics()
      .roundRect(rect.x, rect.y, rect.width, rect.height, 4)
      .fill({
        color: isMatch || isFocus ? marigold : surface,
        alpha: isFocus ? 0.35 : isMatch ? 0.22 : 0.98,
      })
      .stroke({
        width: isFocus || isSelected ? 2 : 1,
        color: strokeColor,
        alpha: strokeAlpha,
      });
    chip.eventMode = "static";
    chip.cursor = "pointer";
    const goalId = rect.goal;
    chip.on("pointertap", () => {
      if (didDrag()) return;
      bus.publish({ kind: "selectGoal", goal: goalId });
      bus.publish({ kind: "openGoalEdit", goal: goalId });
    });
    clip.addChild(chip);
    const label = new pixi.Text({
      text: truncate(title, charsForWidth(rect.width)),
      style: {
        fontFamily: "Nunito, sans-serif",
        fontSize: 13,
        fontStyle: untitled ? "italic" : "normal",
        fontWeight: untitled ? "500" : "normal",
        fill: untitled ? quiet : ink,
      },
    });
    label.x = rect.x + 10;
    label.y = rect.y + 8;
    clip.addChild(label);
  }

  for (const component of layout.components) {
    const cues = componentScrollCues({
      scrollX: input.componentScrollX.get(component.id) ?? 0,
      component,
      trayWidth: width,
    });
    if (!cues.canScrollLeft && !cues.canScrollRight) continue;
    const member = new Set(component.goals);
    const band = rects.filter((rect) => member.has(rect.goal));
    if (band.length === 0) continue;
    let top = band[0]?.y ?? 0;
    let bottom = top;
    for (const rect of band) {
      top = Math.min(top, rect.y);
      bottom = Math.max(bottom, rect.y + rect.height);
    }
    if (bottom < 0 || top > trayHeight) continue;
    const midY = (Math.max(0, top) + Math.min(trayHeight, bottom)) / 2;
    if (cues.canScrollLeft) {
      paintTrayScrollCue({
        pixi,
        world: clip,
        x: 10,
        y: midY,
        direction: "left",
        quiet,
        surface,
      });
    }
    if (cues.canScrollRight) {
      paintTrayScrollCue({
        pixi,
        world: clip,
        x: width - 10,
        y: midY,
        direction: "right",
        quiet,
        surface,
      });
    }
  }
  const goalHits = rects
    .filter((rect) => rect.y + rect.height >= 0 && rect.y <= trayHeight)
    .map((rect) => ({
      goal: rect.goal,
      x: rect.x,
      y: trayTop + rect.y,
      width: rect.width,
      height: rect.height,
    }));
  return { trayScrollY, lastTrayLayout: layout, goalHits };
}

function paintBlocksArrow(input: {
  readonly pixi: PixiModule;
  readonly clip: Container;
  readonly from: TrayNodeRect;
  readonly to: TrayNodeRect;
  readonly ink: number;
}): void {
  const fromMidX = input.from.x + input.from.width / 2;
  const fromMidY = input.from.y + input.from.height / 2;
  const toMidX = input.to.x + input.to.width / 2;
  const toMidY = input.to.y + input.to.height / 2;
  const shareRow =
    input.from.y < input.to.y + input.to.height &&
    input.to.y < input.from.y + input.from.height;
  let startX = fromMidX;
  let startY = fromMidY;
  let endX = toMidX;
  let endY = toMidY;
  if (shareRow) {
    if (fromMidX <= toMidX) {
      startX = input.from.x + input.from.width;
      endX = input.to.x;
    } else {
      startX = input.from.x;
      endX = input.to.x + input.to.width;
    }
    startY = fromMidY;
    endY = toMidY;
  } else if (fromMidY <= toMidY) {
    startY = input.from.y + input.from.height;
    endY = input.to.y;
  } else {
    startY = input.from.y;
    endY = input.to.y + input.to.height;
  }
  const dx = endX - startX;
  const dy = endY - startY;
  const length = Math.hypot(dx, dy);
  if (length < 1) return;
  const unitX = dx / length;
  const unitY = dy / length;
  const headLength = 10;
  const headWidth = 6;
  const baseX = endX - unitX * headLength;
  const baseY = endY - unitY * headLength;
  const sideX = -unitY * headWidth;
  const sideY = unitX * headWidth;
  const arrow = new input.pixi.Graphics()
    .moveTo(startX, startY)
    .lineTo(baseX, baseY)
    .stroke({ width: 2, color: input.ink, alpha: 0.8 });
  input.clip.addChild(arrow);
  const head = new input.pixi.Graphics()
    .moveTo(endX, endY)
    .lineTo(baseX + sideX, baseY + sideY)
    .lineTo(baseX - sideX, baseY - sideY)
    .closePath()
    .fill({ color: input.ink, alpha: 0.8 });
  input.clip.addChild(head);
}

function paintTrayScrollCue(input: {
  readonly pixi: PixiModule;
  readonly world: Container;
  readonly x: number;
  readonly y: number;
  readonly direction: "left" | "right";
  readonly quiet: number;
  readonly surface: number;
}): void {
  const fadeWidth = 44;
  const fadeX = input.direction === "left" ? 0 : input.x - 30;
  const fade = new input.pixi.Graphics()
    .rect(fadeX, input.y - 18, fadeWidth, 36)
    .fill({ color: input.surface, alpha: 0.55 })
    .rect(
      input.direction === "left" ? fadeX : fadeX + 12,
      input.y - 18,
      fadeWidth - 12,
      36,
    )
    .fill({ color: input.surface, alpha: 0.92 });
  input.world.addChild(fade);
  const glyph = new input.pixi.Text({
    text: input.direction === "left" ? "‹" : "›",
    style: {
      fontFamily: "Nunito, sans-serif",
      fontSize: 18,
      fontWeight: "700",
      fill: input.quiet,
    },
  });
  glyph.x = input.x - (input.direction === "left" ? 4 : 6);
  glyph.y = input.y - 12;
  input.world.addChild(glyph);
}
