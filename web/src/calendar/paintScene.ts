import type { CameraController } from "../camera/CameraController.ts";
import type { NowLatch } from "../camera/nowLatch.ts";
import { DAY_MS } from "../domain/scale.ts";
import { instantMs } from "../domain/time.ts";
import type { CycleMembership, CycleRow } from "../domain/types.ts";
import { CHRONOGRAPH_LEGIBLE_PX } from "../focus/chronographLayout.ts";
import { cycleWindow } from "../focus/focusLanes.ts";
import { contentXToScale } from "../projection/layout.ts";
import {
  contentXFromScreenX,
  isochronePolyline,
  pixelsPerMs,
  screenXFromContentX,
  screenYFromTime,
} from "../projection/screen.ts";
import type { ScaleLayout, Viewport } from "../projection/types.ts";
import { type CalendarColors, resolveCssColor } from "./colors.ts";
import { cardLod } from "./lod.ts";
import {
  NOW_PILL_ANCHOR_PX,
  NOW_PILL_HEIGHT_PX,
  placeNowPill,
} from "./nowPill.ts";
import { cycleScreenRect, paintCalendar } from "./paintCalendar.ts";
import { formatNow, formatViewed } from "./ticks.ts";

export type CycleChrono = "active" | "past" | "future" | "unfinished";

export type SceneModel = {
  readonly cycles: readonly CycleRow[];
  readonly layout: ScaleLayout;
  readonly membershipsByCycle: ReadonlyMap<string, CycleMembership>;
  readonly dimmedTracks: ReadonlySet<string>;
  readonly surface: "calendar" | "focus";
  readonly unfinishedCycles: ReadonlySet<string>;
  readonly fluidByCycle: ReadonlyMap<string, string>;
  readonly fluidByTrack: ReadonlyMap<string, string>;
  readonly ribbon: boolean;
  readonly mobile: boolean;
};

export type CrosshairNodes = {
  readonly overlay: SVGSVGElement;
  readonly line: SVGLineElement;
  readonly leftJaw: SVGUseElement;
  readonly rightJaw: SVGUseElement;
  readonly caliperWidth: () => number;
};

export const CROSSHAIR_JAW_WIDTH_PX = 5;
export const CROSSHAIR_JAW_HEIGHT_PX = 16;
const CROSSHAIR_JAW_INSET_PX = 8;
const CALIPER_CLEARANCE_PX = 32;

export type SceneNodes = {
  readonly canvas: HTMLCanvasElement;
  readonly nowLines: readonly SVGPolylineElement[];
  readonly crosshair: CrosshairNodes;
  readonly nowPill: HTMLElement;
  readonly nowLabel: HTMLElement;
  readonly caliper: HTMLElement;
  readonly caliperSizer: HTMLElement;
  readonly viewedLabel: HTMLElement;
  readonly headerNodes: ReadonlyMap<string, HTMLElement>;
  readonly cardNodes: ReadonlyMap<string, HTMLElement>;
};

export type CanvasBuffer = {
  width: number;
  height: number;
  ratio: number;
};

export function requireContext(
  canvas: HTMLCanvasElement,
): CanvasRenderingContext2D {
  const context = canvas.getContext("2d");
  if (context === null) {
    throw new Error("Canvas 2D is unavailable");
  }
  return context;
}

export function resizeCanvasBuffer(
  canvas: HTMLCanvasElement,
  buffer: CanvasBuffer,
  width: number,
  height: number,
  ratio: number,
): void {
  const pixelWidth = Math.max(1, Math.floor(width * ratio));
  const pixelHeight = Math.max(1, Math.floor(height * ratio));
  if (
    buffer.width === pixelWidth &&
    buffer.height === pixelHeight &&
    buffer.ratio === ratio
  ) {
    return;
  }
  canvas.width = pixelWidth;
  canvas.height = pixelHeight;
  canvas.style.width = `${String(width)}px`;
  canvas.style.height = `${String(height)}px`;
  buffer.width = pixelWidth;
  buffer.height = pixelHeight;
  buffer.ratio = ratio;
}

function setAttribute(node: Element, name: string, value: string): void {
  if (node.getAttribute(name) !== value) {
    node.setAttribute(name, value);
  }
}

function setText(node: HTMLElement, text: string): void {
  if (node.textContent !== text) {
    node.textContent = text;
  }
}

function paintCrosshair(
  crosshair: CrosshairNodes,
  viewport: Viewport,
  latch: NowLatch["kind"],
  caliperWidth: number,
): void {
  const { overlay, line, leftJaw, rightJaw } = crosshair;
  setAttribute(overlay, "data-latch", latch);
  const y = String(viewport.centerY);
  const left = CROSSHAIR_JAW_INSET_PX;
  const right = Math.max(
    left,
    viewport.width - caliperWidth - CALIPER_CLEARANCE_PX,
  );
  setAttribute(line, "x1", String(left));
  setAttribute(line, "x2", String(right));
  setAttribute(line, "y1", y);
  setAttribute(line, "y2", y);
  const top = String(viewport.centerY - CROSSHAIR_JAW_HEIGHT_PX / 2);
  setAttribute(
    leftJaw,
    "transform",
    `translate(${String(left + CROSSHAIR_JAW_WIDTH_PX)} ${top}) scale(-1 1)`,
  );
  setAttribute(
    rightJaw,
    "transform",
    `translate(${String(right - CROSSHAIR_JAW_WIDTH_PX)} ${top})`,
  );
}

export function paintScene(
  camera: CameraController,
  nodes: SceneNodes,
  buffer: CanvasBuffer,
  widestPillPx: number,
  model: SceneModel,
  colors: CalendarColors,
): void {
  const snapshot = camera.getSnapshot();
  const layout = model.layout;
  const ratio = window.devicePixelRatio;
  const width = snapshot.viewport.width;
  const height = snapshot.viewport.height;
  const headersLeft = snapshot.viewport.headersLeft;
  resizeCanvasBuffer(nodes.canvas, buffer, width, height, ratio);
  const context = requireContext(nodes.canvas);
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  const trackFills = new Map<string, string>();
  for (const [trackId, fill] of model.fluidByTrack) {
    trackFills.set(trackId, resolveCssColor(nodes.canvas, fill));
  }
  paintCalendar(
    context,
    snapshot,
    layout,
    widestPillPx,
    colors,
    model.dimmedTracks,
    model.surface === "focus",
    trackFills,
    model.mobile ? "#F0ECE3" : "#F2EEE5",
    model.ribbon,
  );

  const nowPoints = isochronePolyline(
    snapshot.nowMs,
    snapshot,
    layout,
    snapshot.viewport,
  )
    .map((point) => `${String(point.x)},${String(point.y)}`)
    .join(" ");
  for (const line of nodes.nowLines) {
    line.setAttribute("points", nowPoints);
  }

  if (layout.bands.length > 0) {
    const pillScale = contentXToScale(
      layout,
      contentXFromScreenX(
        width - NOW_PILL_ANCHOR_PX,
        snapshot,
        snapshot.viewport,
      ),
    );
    const pill = placeNowPill(
      screenYFromTime(snapshot.nowMs, pillScale, snapshot, snapshot.viewport),
      NOW_PILL_HEIGHT_PX,
      snapshot.viewport,
    );
    const pixelsPerDay = pixelsPerMs(pillScale, snapshot) * DAY_MS;
    const nowText = formatNow(snapshot.nowMs, pixelsPerDay);
    setText(nodes.nowLabel, nowText);
    setText(nodes.caliperSizer, nowText);
    setText(
      nodes.viewedLabel,
      formatViewed(snapshot.t0, snapshot.nowMs, pixelsPerDay),
    );
    const caliperTop = snapshot.viewport.centerY - NOW_PILL_HEIGHT_PX / 2;
    nodes.caliper.style.transform = `translate3d(0, ${String(caliperTop)}px, 0)`;
    nodes.nowPill.dataset.dir = pill.direction;
    nodes.nowPill.style.transform = `translate3d(0, ${String(pill.top)}px, 0)`;
    paintCrosshair(
      nodes.crosshair,
      snapshot.viewport,
      snapshot.latch,
      nodes.crosshair.caliperWidth(),
    );
  }

  for (const [trackId, node] of nodes.headerNodes) {
    const band = layout.bands.find((entry) => entry.trackId === trackId);
    if (band === undefined) {
      node.style.visibility = "hidden";
      node.style.width = "0px";
      continue;
    }
    node.style.visibility = "visible";
    const bandLeft = screenXFromContentX(
      band.contentLeft,
      snapshot,
      snapshot.viewport,
    );
    const right = screenXFromContentX(
      band.contentRight,
      snapshot,
      snapshot.viewport,
    );
    const bandWidth = right - bandLeft;
    node.style.transform = `translate3d(${String(bandLeft - headersLeft)}px, 0, 0)`;
    node.style.width = `${String(bandWidth)}px`;
    node.dataset.density =
      model.surface === "focus"
        ? "full"
        : bandWidth < 72
          ? "dot"
          : bandWidth < 128
            ? "name"
            : "full";
  }

  for (const cycle of model.cycles) {
    const membership = model.membershipsByCycle.get(cycle.cycle);
    const node = nodes.cardNodes.get(cycle.cycle);
    if (membership === undefined || node === undefined) {
      if (node !== undefined) {
        node.style.display = "none";
      }
      continue;
    }
    if (model.ribbon) {
      node.style.display = "none";
      continue;
    }
    if (!layout.bands.some((band) => band.trackId === membership.track)) {
      node.style.display = "none";
      continue;
    }
    const rect = cycleScreenRect(
      cycle,
      membership,
      snapshot,
      layout,
      widestPillPx,
      model.surface === "focus",
    );
    if (
      rect === null ||
      rect.top + rect.height < snapshot.viewport.top ||
      rect.top > snapshot.viewport.height ||
      rect.left + rect.width < 0 ||
      rect.left > snapshot.viewport.width
    ) {
      node.style.display = "none";
      continue;
    }
    const lod = cardLod(rect.width, rect.height);
    node.style.display = "flex";
    node.dataset.lod = lod;
    const clipped =
      rect.left < 0 || rect.left + rect.width > snapshot.viewport.width;
    node.dataset.legible =
      model.surface === "focus" &&
      (rect.width < CHRONOGRAPH_LEGIBLE_PX || clipped)
        ? "false"
        : "true";
    node.style.width = `${String(rect.width)}px`;
    node.style.height = `${String(rect.height)}px`;
    node.style.transform = `translate3d(${String(rect.left)}px, ${String(rect.top)}px, 0)`;
    if (model.surface === "focus") {
      const startMs = instantMs(cycle.interval.startTime);
      const endMs = instantMs(cycle.interval.endTime);
      const span = Math.max(1, endMs - startMs);
      const elapsed = Math.min(
        1,
        Math.max(0, (snapshot.nowMs - startMs) / span),
      );
      const window = cycleWindow(cycle, snapshot.nowMs);
      const chrono: CycleChrono = model.unfinishedCycles.has(cycle.cycle)
        ? "unfinished"
        : window === "past"
          ? "past"
          : window === "future"
            ? "future"
            : "active";
      node.dataset.chrono = chrono;
      node.style.setProperty("--wt-elapsed", `${String(elapsed * 100)}%`);
      const fluid = model.fluidByCycle.get(cycle.cycle);
      if (fluid !== undefined) {
        node.style.setProperty("--wt-fluid", fluid);
      }
      const left = node.querySelector(".wt-cycle-left");
      if (left instanceof HTMLElement) {
        const remainMs = endMs - snapshot.nowMs;
        const hours = Math.max(1, Math.ceil(remainMs / 3_600_000));
        left.textContent =
          chrono === "active" && remainMs > 0 ? `${String(hours)}h left` : "";
      }
    } else {
      delete node.dataset.chrono;
      node.style.removeProperty("--wt-elapsed");
      node.style.removeProperty("--wt-fluid");
    }
  }
}
