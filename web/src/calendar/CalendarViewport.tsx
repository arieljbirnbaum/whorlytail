import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { CameraController } from "../camera/CameraController.ts";
import { planAccentSolidVar } from "../domain/planAccent.ts";
import { scaleLabel } from "../domain/scale.ts";
import { instantMs } from "../domain/time.ts";
import type { Goal, PlanAccentAssignment } from "../domain/types.ts";
import { buildScaleLayout } from "../projection/layout.ts";
import { cycleMembershipSelectors } from "../store/cycleMembershipsSlice.ts";
import { cycleSelectors } from "../store/cyclesSlice.ts";
import { goalSelectors } from "../store/goalsSlice.ts";
import { useAppSelector } from "../store/hooks.ts";
import { planAccentSelectors } from "../store/planAccentsSlice.ts";
import { planSelectors } from "../store/plansSlice.ts";
import { scheduleSelectors } from "../store/scheduleSlice.ts";
import { trackSelectors } from "../store/tracksSlice.ts";
import { readCalendarColors } from "./colors.ts";
import { NowArrow } from "./NowArrow.tsx";
import {
  type CanvasBuffer,
  type PillSize,
  paintScene,
  type SceneModel,
  type SceneNodes,
} from "./paintScene.ts";
import { formatNowClock } from "./ticks.ts";

function indexById<T>(
  values: readonly T[],
  key: (value: T) => string,
): Map<string, T> {
  const map = new Map<string, T>();
  for (const value of values) {
    map.set(key(value), value);
  }
  return map;
}

function collectNodes(
  root: HTMLElement,
  selector: string,
  datasetKey: "trackHeader" | "cycleCard",
): Map<string, HTMLElement> {
  const map = new Map<string, HTMLElement>();
  for (const node of root.querySelectorAll(selector)) {
    if (!(node instanceof HTMLElement)) {
      continue;
    }
    const id = node.dataset[datasetKey];
    if (id === undefined) {
      continue;
    }
    map.set(id, node);
  }
  return map;
}

export function CalendarViewport(props: { readonly nowMs: number }) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const nowHaloRef = useRef<SVGPolylineElement | null>(null);
  const nowLineRef = useRef<SVGPolylineElement | null>(null);
  const nowHudRef = useRef<HTMLButtonElement | null>(null);
  const nowPillRef = useRef<HTMLSpanElement | null>(null);
  const headerRef = useRef<HTMLDivElement | null>(null);
  const cameraRef = useRef<CameraController | null>(null);
  const initialNowRef = useRef(props.nowMs);
  const paintRef = useRef<(() => void) | null>(null);
  const bufferRef = useRef<CanvasBuffer>({ width: 0, height: 0, ratio: 0 });
  const headerNodesRef = useRef<Map<string, HTMLElement>>(new Map());
  const cardNodesRef = useRef<Map<string, HTMLElement>>(new Map());

  const plans = useAppSelector((state) => planSelectors.selectAll(state.plans));
  const planAccents = useAppSelector((state) =>
    planAccentSelectors.selectAll(state.planAccents),
  );
  const tracks = useAppSelector((state) =>
    trackSelectors.selectAll(state.tracks),
  );
  const cycles = useAppSelector((state) =>
    cycleSelectors.selectAll(state.cycles),
  );
  const memberships = useAppSelector((state) =>
    cycleMembershipSelectors.selectAll(state.cycleMemberships),
  );
  const goals = useAppSelector((state) => goalSelectors.selectAll(state.goals));
  const schedule = useAppSelector((state) =>
    scheduleSelectors.selectAll(state.schedule),
  );

  const layout = useMemo(
    () =>
      buildScaleLayout(
        tracks.map((track) => ({
          id: track.track,
          scale: track.scale,
          order: track.order,
        })),
      ),
    [tracks],
  );

  const plansById = useMemo(
    () => indexById(plans, (plan) => plan.plan),
    [plans],
  );
  const accentsByPlan = useMemo(() => {
    const map = new Map<string, PlanAccentAssignment["accent"]>();
    for (const entry of planAccents) {
      map.set(entry.plan, entry.accent);
    }
    return map;
  }, [planAccents]);
  const tracksById = useMemo(
    () => indexById(tracks, (track) => track.track),
    [tracks],
  );
  const membershipsByCycle = useMemo(
    () => indexById(memberships, (entry) => entry.cycle),
    [memberships],
  );
  const goalsById = useMemo(
    () => indexById(goals, (goal) => goal.goal),
    [goals],
  );

  const model = useMemo<SceneModel>(
    () => ({ cycles, layout, membershipsByCycle }),
    [cycles, layout, membershipsByCycle],
  );
  const modelRef = useRef(model);

  useEffect(() => {
    const camera = new CameraController(
      modelRef.current.layout,
      initialNowRef.current,
    );
    cameraRef.current = camera;
    const host = hostRef.current;
    const canvas = canvasRef.current;
    const nowHalo = nowHaloRef.current;
    const nowLine = nowLineRef.current;
    const nowHud = nowHudRef.current;
    const nowPill = nowPillRef.current;
    if (
      host === null ||
      canvas === null ||
      nowHalo === null ||
      nowLine === null ||
      nowHud === null ||
      nowPill === null
    ) {
      throw new Error("Calendar viewport nodes are missing");
    }

    // Measured outside paint so a frame never forces a layout.
    let nowPillSize: PillSize = { width: 0, height: 0 };
    const paint = () => {
      const colors = readCalendarColors(host);
      if (colors === null) {
        return;
      }
      const sceneNodes: SceneNodes = {
        canvas,
        nowLines: [nowHalo, nowLine],
        nowPill: nowHud,
        nowPillSize,
        headerNodes: headerNodesRef.current,
        cardNodes: cardNodesRef.current,
      };
      paintScene(
        camera,
        sceneNodes,
        bufferRef.current,
        modelRef.current,
        colors,
      );
    };
    paintRef.current = paint;

    // WebKit can run this before the stylesheet applies. The first resize fits
    // the zoom, so it must not measure the unstyled host.
    const resize = () => {
      if (readCalendarColors(host) === null) {
        requestAnimationFrame(() => {
          if (paintRef.current === paint) {
            resize();
          }
        });
        return;
      }
      nowPillSize = {
        width: nowPill.offsetWidth,
        height: nowPill.offsetHeight,
      };
      camera.resize(host.clientWidth, host.clientHeight);
    };
    resize();
    const observer = new ResizeObserver(() => {
      resize();
    });
    observer.observe(host);
    observer.observe(nowPill);
    // Canvas text painted before the web font arrives keeps the fallback face.
    document.fonts.addEventListener("loadingdone", paint);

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
      camera.dispose();
      observer.disconnect();
      document.fonts.removeEventListener("loadingdone", paint);
      host.removeEventListener("pointerdown", onPointerDown);
      host.removeEventListener("pointermove", onPointerMove);
      host.removeEventListener("pointerup", onPointerUp);
      host.removeEventListener("pointercancel", onPointerUp);
      host.removeEventListener("wheel", onWheel);
      paintRef.current = null;
      cameraRef.current = null;
    };
  }, []);

  useEffect(() => {
    const camera = cameraRef.current;
    if (camera !== null) {
      camera.setNow(props.nowMs);
    }
  }, [props.nowMs]);

  useEffect(() => {
    const camera = cameraRef.current;
    if (camera !== null) {
      camera.setLayout(layout);
    }
  }, [layout]);

  useLayoutEffect(() => {
    modelRef.current = model;
    const overlay = overlayRef.current;
    const headers = headerRef.current;
    if (overlay !== null) {
      cardNodesRef.current = collectNodes(
        overlay,
        "[data-cycle-card]",
        "cycleCard",
      );
    }
    if (headers !== null) {
      headerNodesRef.current = collectNodes(
        headers,
        "[data-track-header]",
        "trackHeader",
      );
    }
    const paint = paintRef.current;
    if (paint !== null) {
      paint();
    }
  }, [model]);

  const goalsByCycle = useMemo(() => {
    const map = new Map<string, Goal[]>();
    for (const placement of schedule) {
      const goal = goalsById.get(placement.goal);
      if (goal === undefined) {
        continue;
      }
      const existing = map.get(placement.cycle);
      if (existing === undefined) {
        map.set(placement.cycle, [goal]);
      } else {
        existing.push(goal);
      }
    }
    return map;
  }, [goalsById, schedule]);

  return (
    <div className="wt-calendar" ref={hostRef}>
      <canvas className="wt-calendar-canvas" ref={canvasRef} />
      <div className="wt-cycle-overlay" ref={overlayRef}>
        {cycles.map((cycle) => {
          const membership = membershipsByCycle.get(cycle.cycle);
          const track =
            membership === undefined
              ? undefined
              : tracksById.get(membership.track);
          const accent =
            track === undefined
              ? "slate"
              : (accentsByPlan.get(track.plan) ?? "slate");
          const cycleGoals = goalsByCycle.get(cycle.cycle) ?? [];
          return (
            <article
              key={cycle.cycle}
              className="wt-cycle-card"
              data-cycle-card={cycle.cycle}
            >
              <span
                className="wt-cycle-accent"
                style={{ background: planAccentSolidVar(accent) }}
              />
              <h2 className="wt-cycle-title">
                {new Date(
                  instantMs(cycle.interval.startTime),
                ).toLocaleDateString("en-GB", {
                  day: "numeric",
                  month: "short",
                })}
              </h2>
              <p className="wt-cycle-when">
                {new Date(instantMs(cycle.interval.endTime)).toLocaleDateString(
                  "en-GB",
                  {
                    day: "numeric",
                    month: "short",
                  },
                )}
              </p>
              <ul className="wt-cycle-items">
                {cycleGoals.map((goal) => (
                  <li key={goal.goal}>{goal.title}</li>
                ))}
              </ul>
            </article>
          );
        })}
      </div>
      <svg className="wt-now-overlay" aria-hidden="true">
        <polyline className="wt-now-halo" ref={nowHaloRef} />
        <polyline className="wt-now-line" ref={nowLineRef} />
      </svg>
      <div className="wt-track-headers" ref={headerRef}>
        {tracks.map((track) => {
          const plan = plansById.get(track.plan);
          const accent = accentsByPlan.get(track.plan) ?? "slate";
          return (
            <header
              key={track.track}
              className="wt-track-header"
              data-track-header={track.track}
            >
              <span
                className="wt-plan-dot"
                style={{ background: planAccentSolidVar(accent) }}
              />
              <span className="wt-track-name">
                {plan === undefined ? track.track : plan.name}
              </span>
              <span className="wt-track-scale">{scaleLabel(track.scale)}</span>
            </header>
          );
        })}
      </div>
      <button
        type="button"
        className="wt-now-hud"
        ref={nowHudRef}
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
        <NowArrow />
        <span className="wt-now-pill" ref={nowPillRef}>
          Now · {formatNowClock(props.nowMs)}
        </span>
      </button>
    </div>
  );
}
