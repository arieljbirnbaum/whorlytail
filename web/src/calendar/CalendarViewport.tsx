import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  CameraController,
  TRACK_HEADER_HEIGHT,
} from "../camera/CameraController.ts";
import { planAccent } from "../domain/planAccent.ts";
import { scaleLabel } from "../domain/scale.ts";
import type { Cycle, Dependency, Item, Plan, Track } from "../domain/types.ts";
import { buildScaleLayout } from "../projection/layout.ts";
import { isochroneY, screenXFromContentX } from "../projection/screen.ts";
import type { ScaleLayout } from "../projection/types.ts";
import { cycleSelectors } from "../store/cyclesSlice.ts";
import { dependencySelectors } from "../store/dependenciesSlice.ts";
import { useAppSelector } from "../store/hooks.ts";
import { itemSelectors } from "../store/itemsSlice.ts";
import { planSelectors } from "../store/plansSlice.ts";
import { trackSelectors } from "../store/tracksSlice.ts";
import { cardLod } from "./lod.ts";
import { cycleScreenRect, paintCalendar } from "./paintCalendar.ts";

type NowHud = {
  readonly visible: boolean;
  readonly direction: "up" | "down";
};

type SceneModel = {
  readonly plans: readonly Plan[];
  readonly tracks: readonly Track[];
  readonly cycles: readonly Cycle[];
  readonly items: readonly Item[];
  readonly dependencies: readonly Dependency[];
  readonly layout: ScaleLayout;
  readonly plansById: ReadonlyMap<string, Plan>;
  readonly tracksById: ReadonlyMap<string, Track>;
  readonly itemsById: ReadonlyMap<string, Item>;
};

function requireContext(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const context = canvas.getContext("2d");
  if (context === null) {
    throw new Error("Canvas 2D is unavailable");
  }
  return context;
}

function paintScene(
  camera: CameraController,
  canvas: HTMLCanvasElement,
  overlay: HTMLDivElement,
  headers: HTMLDivElement,
  arcs: SVGSVGElement,
  model: SceneModel,
  setNowHud: (update: (current: NowHud) => NowHud) => void,
): void {
  const snapshot = camera.getSnapshot();
  const layout = model.layout;
  const ratio = window.devicePixelRatio;
  const width = snapshot.viewport.width;
  const height = snapshot.viewport.height;
  canvas.width = Math.max(1, Math.floor(width * ratio));
  canvas.height = Math.max(1, Math.floor(height * ratio));
  canvas.style.width = `${String(width)}px`;
  canvas.style.height = `${String(height)}px`;
  const context = requireContext(canvas);
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  paintCalendar(context, snapshot, {
    tracks: model.tracks,
    plans: model.plansById,
    cycles: model.cycles,
    layout,
  });

  const headerNodes = headers.querySelectorAll("[data-track-header]");
  for (const node of headerNodes) {
    if (!(node instanceof HTMLElement)) {
      continue;
    }
    const trackId = node.dataset.trackHeader;
    if (trackId === undefined) {
      continue;
    }
    const band = layout.bands.find((entry) => entry.trackId === trackId);
    if (band === undefined) {
      continue;
    }
    const left = screenXFromContentX(
      band.contentLeft,
      snapshot,
      layout,
      snapshot.viewport,
    );
    const right = screenXFromContentX(
      band.contentRight,
      snapshot,
      layout,
      snapshot.viewport,
    );
    const width = Math.max(0, right - left);
    node.style.transform = `translate3d(${String(left)}px, 0, 0)`;
    node.style.width = `${String(width)}px`;
    node.dataset.density = width < 72 ? "dot" : width < 128 ? "name" : "full";
  }

  const cardNodes = overlay.querySelectorAll("[data-cycle-card]");
  for (const node of cardNodes) {
    if (!(node instanceof HTMLElement)) {
      continue;
    }
    const cycleId = node.dataset.cycleCard;
    if (cycleId === undefined) {
      continue;
    }
    const cycle = model.cycles.find((entry) => entry.id === cycleId);
    if (cycle === undefined) {
      node.style.display = "none";
      continue;
    }
    const track = model.tracksById.get(cycle.trackId);
    if (track === undefined) {
      node.style.display = "none";
      continue;
    }
    const rect = cycleScreenRect(cycle, track, snapshot, layout);
    if (
      rect === null ||
      rect.top + rect.height < TRACK_HEADER_HEIGHT ||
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
    node.style.width = `${String(rect.width)}px`;
    node.style.height = `${String(rect.height)}px`;
    node.style.transform = `translate3d(${String(rect.left)}px, ${String(rect.top)}px, 0)`;
  }

  const arcNodes = arcs.querySelectorAll("[data-dependency-arc]");
  for (const node of arcNodes) {
    if (!(node instanceof SVGPathElement)) {
      continue;
    }
    const dependencyId = node.dataset.dependencyArc;
    if (dependencyId === undefined) {
      continue;
    }
    const dependency = model.dependencies.find(
      (entry) => entry.id === dependencyId,
    );
    if (dependency === undefined) {
      node.setAttribute("d", "");
      continue;
    }
    const blocker = model.itemsById.get(dependency.edge.blocker);
    const blocked = model.itemsById.get(dependency.edge.blocked);
    if (blocker === undefined || blocked === undefined) {
      node.setAttribute("d", "");
      continue;
    }
    const blockerCycle = model.cycles.find(
      (entry) => entry.id === blocker.cycleId,
    );
    const blockedCycle = model.cycles.find(
      (entry) => entry.id === blocked.cycleId,
    );
    if (blockerCycle === undefined || blockedCycle === undefined) {
      node.setAttribute("d", "");
      continue;
    }
    const blockerTrack = model.tracksById.get(blockerCycle.trackId);
    const blockedTrack = model.tracksById.get(blockedCycle.trackId);
    if (blockerTrack === undefined || blockedTrack === undefined) {
      node.setAttribute("d", "");
      continue;
    }
    const from = cycleScreenRect(blockerCycle, blockerTrack, snapshot, layout);
    const to = cycleScreenRect(blockedCycle, blockedTrack, snapshot, layout);
    if (from === null || to === null) {
      node.setAttribute("d", "");
      continue;
    }
    const x1 = from.left + from.width;
    const y1 = from.top + from.height / 2;
    const x2 = to.left;
    const y2 = to.top + to.height / 2;
    const curve = Math.max(36, Math.abs(x2 - x1) * 0.45);
    node.setAttribute(
      "d",
      `M ${String(x1)} ${String(y1)} C ${String(x1 + curve)} ${String(y1)}, ${String(x2 - curve)} ${String(y2)}, ${String(x2)} ${String(y2)}`,
    );
  }

  const nowY = isochroneY(
    snapshot.viewport.centerX,
    snapshot.nowMs,
    snapshot,
    layout,
    snapshot.viewport,
  );
  const onScreen =
    nowY >= TRACK_HEADER_HEIGHT + 8 && nowY <= snapshot.viewport.height - 8;
  setNowHud((current) => {
    const direction = nowY < snapshot.viewport.centerY ? "up" : "down";
    if (current.visible === !onScreen && current.direction === direction) {
      return current;
    }
    return { visible: !onScreen, direction };
  });
}

export function CalendarViewport(props: { readonly nowMs: number }) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const headerRef = useRef<HTMLDivElement | null>(null);
  const arcsRef = useRef<SVGSVGElement | null>(null);
  const cameraRef = useRef<CameraController | null>(null);
  const paintRef = useRef<(() => void) | null>(null);
  const [nowHud, setNowHud] = useState<NowHud>({
    visible: false,
    direction: "down",
  });

  const plans = useAppSelector((state) => planSelectors.selectAll(state.plans));
  const tracks = useAppSelector((state) =>
    trackSelectors.selectAll(state.tracks),
  );
  const cycles = useAppSelector((state) =>
    cycleSelectors.selectAll(state.cycles),
  );
  const items = useAppSelector((state) => itemSelectors.selectAll(state.items));
  const dependencies = useAppSelector((state) =>
    dependencySelectors.selectAll(state.dependencies),
  );

  const layout = useMemo(
    () =>
      buildScaleLayout(
        tracks.map((track) => ({
          id: track.id,
          scale: track.scale,
          order: track.order,
        })),
      ),
    [tracks],
  );

  const plansById = useMemo(() => {
    const map = new Map<string, Plan>();
    for (const plan of plans) {
      map.set(plan.id, plan);
    }
    return map;
  }, [plans]);

  const tracksById = useMemo(() => {
    const map = new Map<string, Track>();
    for (const track of tracks) {
      map.set(track.id, track);
    }
    return map;
  }, [tracks]);

  const itemsById = useMemo(() => {
    const map = new Map<string, Item>();
    for (const item of items) {
      map.set(item.id, item);
    }
    return map;
  }, [items]);

  const modelRef = useRef<SceneModel>({
    plans,
    tracks,
    cycles,
    items,
    dependencies,
    layout,
    plansById,
    tracksById,
    itemsById,
  });
  modelRef.current = {
    plans,
    tracks,
    cycles,
    items,
    dependencies,
    layout,
    plansById,
    tracksById,
    itemsById,
  };

  useEffect(() => {
    const camera = new CameraController(modelRef.current.layout, props.nowMs);
    cameraRef.current = camera;
    const host = hostRef.current;
    const canvas = canvasRef.current;
    const overlay = overlayRef.current;
    const headers = headerRef.current;
    const arcs = arcsRef.current;
    if (
      host === null ||
      canvas === null ||
      overlay === null ||
      headers === null ||
      arcs === null
    ) {
      throw new Error("Calendar viewport nodes are missing");
    }

    const paint = () => {
      paintScene(
        camera,
        canvas,
        overlay,
        headers,
        arcs,
        modelRef.current,
        setNowHud,
      );
    };
    paintRef.current = paint;

    const resize = () => {
      camera.resize(host.clientWidth, host.clientHeight);
    };
    resize();
    const observer = new ResizeObserver(() => {
      resize();
    });
    observer.observe(host);

    const unsubscribe = camera.subscribe(() => {
      paint();
    });
    paint();

    const localPoint = (event: PointerEvent) => {
      const box = host.getBoundingClientRect();
      return { x: event.clientX - box.left, y: event.clientY - box.top };
    };

    const onPointerDown = (event: PointerEvent) => {
      if (
        event.target instanceof Element &&
        event.target.closest(".wt-now-hud") !== null
      ) {
        return;
      }
      host.setPointerCapture(event.pointerId);
      const point = localPoint(event);
      camera.pointerDown(event.pointerId, point.x, point.y);
    };
    const onPointerMove = (event: PointerEvent) => {
      const point = localPoint(event);
      camera.pointerMove(event.pointerId, point.x, point.y);
    };
    const onPointerUp = (event: PointerEvent) => {
      camera.pointerUp(event.pointerId);
    };
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const box = host.getBoundingClientRect();
      camera.wheel(
        event.deltaX,
        event.deltaY,
        {
          shiftKey: event.shiftKey,
          ctrlKey: event.ctrlKey,
          metaKey: event.metaKey,
        },
        event.clientX - box.left,
        event.clientY - box.top,
      );
    };

    host.addEventListener("pointerdown", onPointerDown);
    host.addEventListener("pointermove", onPointerMove);
    host.addEventListener("pointerup", onPointerUp);
    host.addEventListener("pointercancel", onPointerUp);
    host.addEventListener("wheel", onWheel, { passive: false });

    return () => {
      unsubscribe();
      observer.disconnect();
      host.removeEventListener("pointerdown", onPointerDown);
      host.removeEventListener("pointermove", onPointerMove);
      host.removeEventListener("pointerup", onPointerUp);
      host.removeEventListener("pointercancel", onPointerUp);
      host.removeEventListener("wheel", onWheel);
      paintRef.current = null;
    };
  }, [props.nowMs]);

  useEffect(() => {
    const camera = cameraRef.current;
    if (camera !== null) {
      camera.setLayout(layout);
    }
  }, [layout]);

  useLayoutEffect(() => {
    const paint = paintRef.current;
    if (paint !== null) {
      paint();
    }
  });

  return (
    <div className="wt-calendar" ref={hostRef}>
      <canvas className="wt-calendar-canvas" ref={canvasRef} />
      <svg className="wt-calendar-arcs" ref={arcsRef} aria-hidden="true">
        {dependencies.map((dependency) => (
          <path
            key={dependency.id}
            data-dependency-arc={dependency.id}
            className="wt-dependency-arc"
          />
        ))}
      </svg>
      <div className="wt-cycle-overlay" ref={overlayRef}>
        {cycles.map((cycle) => {
          const track = tracksById.get(cycle.trackId);
          const plan =
            track === undefined ? undefined : plansById.get(track.planId);
          const accent = planAccent(plan === undefined ? "slate" : plan.accent);
          const cycleItems = items.filter((item) => item.cycleId === cycle.id);
          return (
            <article
              key={cycle.id}
              className="wt-cycle-card"
              data-cycle-card={cycle.id}
              data-lod="full"
              style={{
                background: accent.bg,
                color: accent.fg,
                borderColor: accent.solid,
              }}
            >
              <h2 className="wt-cycle-title">{cycle.title}</h2>
              <p className="wt-cycle-when">
                {new Date(cycle.startMs).toLocaleDateString("en-GB", {
                  day: "numeric",
                  month: "short",
                })}
              </p>
              <ul className="wt-cycle-items">
                {cycleItems.map((item) => (
                  <li key={item.id}>{item.title}</li>
                ))}
              </ul>
            </article>
          );
        })}
      </div>
      <div className="wt-track-headers" ref={headerRef}>
        {tracks.map((track) => {
          const plan = plansById.get(track.planId);
          const accent = planAccent(plan === undefined ? "slate" : plan.accent);
          return (
            <header
              key={track.id}
              className="wt-track-header"
              data-track-header={track.id}
            >
              <span
                className="wt-plan-dot"
                style={{ background: accent.solid }}
              />
              <span className="wt-track-name">{track.title}</span>
              <span className="wt-track-scale">{scaleLabel(track.scale)}</span>
            </header>
          );
        })}
      </div>
      {nowHud.visible ? (
        <button
          type="button"
          className="wt-now-hud"
          data-dir={nowHud.direction}
          onPointerDown={(event) => {
            event.stopPropagation();
          }}
          onClick={() => {
            const camera = cameraRef.current;
            if (camera !== null) {
              camera.centerOnNow();
            }
          }}
        >
          <span className="wt-now-pill">Now</span>
          <span className="wt-now-arrow" aria-hidden="true">
            {nowHud.direction === "up" ? "↑" : "↓"}
          </span>
        </button>
      ) : null}
    </div>
  );
}
