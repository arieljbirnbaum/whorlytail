import {
  type MouseEvent,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { CameraController } from "../camera/CameraController.ts";
import type { NowLatch } from "../camera/nowLatch.ts";
import { freeInterval, keepingScales } from "../domain/cycleEditing.ts";
import { cycleIdIn } from "../domain/ids.ts";
import { planAccentSolidVar } from "../domain/planAccent.ts";
import { scaleGlyph, scaleLabel } from "../domain/scale.ts";
import { instantMs } from "../domain/time.ts";
import type {
  Goal,
  PlanAccentAssignment,
  TrackLayout,
} from "../domain/types.ts";
import { planChange } from "../domain/undo.ts";
import { editingZone } from "../domain/wallClock.ts";
import {
  type ChronographGeometry,
  chronographX0,
  interpolateScaleLayout,
} from "../focus/chronographLayout.ts";
import {
  useSharedFocusModel,
  useVisibleTracks,
} from "../focus/useFocusModel.tsx";
import { Icon, iconHref } from "../Icon.tsx";
import { useWorkspaceEditor } from "../modals/WorkspaceEditor.tsx";
import { subscribeToTheme } from "../preferences/theme.ts";
import { usePlanPreferences } from "../preferences/ViewPreferences.tsx";
import { buildScaleLayout } from "../projection/layout.ts";
import type { Camera, ScaleLayout } from "../projection/types.ts";
import { tablesOf } from "../replica/optimistic.ts";
import { useSurface } from "../shell/surface.tsx";
import { cycleMembershipSelectors } from "../store/cycleMembershipsSlice.ts";
import { cycleSelectors } from "../store/cyclesSlice.ts";
import { goalSelectors } from "../store/goalsSlice.ts";
import { useAppSelector } from "../store/hooks.ts";
import { planAccentSelectors } from "../store/planAccentsSlice.ts";
import { planSelectors } from "../store/plansSlice.ts";
import { scheduleSelectors } from "../store/scheduleSlice.ts";
import { TAP_SLOP_PX } from "../ui/pointer.ts";
import {
  MOBILE_QUERY,
  mediaMatches,
  REDUCED_MOTION_QUERY,
  useMediaQuery,
} from "../ui/useMediaQuery.ts";
import { CaliperJaw } from "./CaliperJaw.tsx";
import { readCalendarColors } from "./colors.ts";
import { NowArrow } from "./NowArrow.tsx";
import { TICK_FONTS, widestTickPill } from "./paintCalendar.ts";
import {
  type CanvasBuffer,
  CROSSHAIR_JAW_HEIGHT_PX,
  CROSSHAIR_JAW_WIDTH_PX,
  paintScene,
  requireContext,
  type SceneModel,
  type SceneNodes,
} from "./paintScene.ts";

const LIVE_CLOCK_MS = 1_000;

const LATCH_STATUS_ID = "wt-latch-status";

type Tap = {
  readonly pointerId: number;
  readonly x: number;
  readonly y: number;
  readonly target: HTMLElement;
};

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

export function CalendarViewport(props: {
  readonly initialNowMs: number;
  readonly chronograph: ChronographGeometry;
}) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const nowHaloRef = useRef<SVGPolylineElement | null>(null);
  const nowLineRef = useRef<SVGPolylineElement | null>(null);
  const crosshairRef = useRef<SVGSVGElement | null>(null);
  const crosshairLineRef = useRef<SVGLineElement | null>(null);
  const leftJawRef = useRef<SVGUseElement | null>(null);
  const rightJawRef = useRef<SVGUseElement | null>(null);
  const nowHudRef = useRef<HTMLButtonElement | null>(null);
  const nowLabelRef = useRef<HTMLSpanElement | null>(null);
  const caliperRef = useRef<HTMLDivElement | null>(null);
  const caliperSizerRef = useRef<HTMLSpanElement | null>(null);
  const viewedLabelRef = useRef<HTMLSpanElement | null>(null);
  const headerRef = useRef<HTMLDivElement | null>(null);
  const cameraRef = useRef<CameraController | null>(null);
  const calendarViewRef = useRef<Camera | null>(null);
  const [latch, setLatch] = useState<NowLatch["kind"]>("open");
  const initialNowRef = useRef(props.initialNowMs);
  const paintRef = useRef<(() => void) | null>(null);
  const bufferRef = useRef<CanvasBuffer>({ width: 0, height: 0, ratio: 0 });
  const headerNodesRef = useRef<Map<string, HTMLElement>>(new Map());
  const cardNodesRef = useRef<Map<string, HTMLElement>>(new Map());

  const plans = useAppSelector((state) => planSelectors.selectAll(state.plans));
  const planAccents = useAppSelector((state) =>
    planAccentSelectors.selectAll(state.planAccents),
  );
  const { visibilityOf, allPlansHidden } = usePlanPreferences();
  const editor = useWorkspaceEditor();
  const { surface, peek } = useSurface();
  const mobile = useMediaQuery(MOBILE_QUERY);
  const surfaceRef = useRef(surface);
  const peekRef = useRef(peek);
  const chronographRef = useRef(props.chronograph);
  peekRef.current = peek;
  chronographRef.current = props.chronograph;
  const tapHandlerRef = useRef<(target: HTMLElement) => void>(() => undefined);
  const tracks = useVisibleTracks();
  const focus = useSharedFocusModel();
  const dimmedTracks = useMemo(
    () =>
      new Set(
        tracks
          .filter((track) => visibilityOf(track.plan) === "dim")
          .map((track) => track.track),
      ),
    [tracks, visibilityOf],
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

  const layoutTracks = useMemo(
    () =>
      tracks.map((track) => ({
        id: track.track,
        scale: track.scale,
        order: track.order,
      })),
    [tracks],
  );
  const targetLayout = useMemo(
    () =>
      surface === "focus"
        ? props.chronograph.layout
        : buildScaleLayout(layoutTracks),
    [surface, props.chronograph, layoutTracks],
  );
  const [displayedLayout, setDisplayedLayout] = useState<ScaleLayout | null>(
    null,
  );
  const layout = displayedLayout ?? targetLayout;
  const displayedLayoutRef = useRef(layout);
  displayedLayoutRef.current = layout;
  const morphFrameRef = useRef(0);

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

  const model = useMemo<SceneModel>(() => {
    const visibleTracks = new Set(tracks.map((track) => track.track));
    const visibleCycles = cycles.filter((cycle) => {
      const membership = membershipsByCycle.get(cycle.cycle);
      return membership !== undefined && visibleTracks.has(membership.track);
    });
    const fluidByCycle = new Map<string, string>();
    const fluidByTrack = new Map<string, string>();
    for (const track of tracks) {
      fluidByTrack.set(
        track.track,
        planAccentSolidVar(accentsByPlan.get(track.plan) ?? "slate"),
      );
    }
    for (const cycle of visibleCycles) {
      const membership = membershipsByCycle.get(cycle.cycle);
      const track =
        membership === undefined ? undefined : tracksById.get(membership.track);
      const accent =
        track === undefined
          ? "slate"
          : (accentsByPlan.get(track.plan) ?? "slate");
      fluidByCycle.set(cycle.cycle, planAccentSolidVar(accent));
    }
    return {
      cycles: visibleCycles,
      layout,
      membershipsByCycle,
      dimmedTracks,
      surface,
      unfinishedCycles: focus.unfinished,
      fluidByCycle,
      fluidByTrack,
      ribbon: surface === "focus" && mobile && peek === 0,
      mobile,
    };
  }, [
    cycles,
    layout,
    membershipsByCycle,
    tracks,
    dimmedTracks,
    surface,
    tracksById,
    accentsByPlan,
    focus.unfinished,
    mobile,
    peek,
  ]);
  const modelRef = useRef(model);

  useEffect(() => {
    const camera = new CameraController(
      modelRef.current.layout,
      initialNowRef.current,
    );
    cameraRef.current = camera;
    if (surfaceRef.current === "focus") {
      camera.placeChronograph(
        chronographX0(chronographRef.current, peekRef.current),
      );
    }
    const host = hostRef.current;
    const canvas = canvasRef.current;
    const nowHalo = nowHaloRef.current;
    const nowLine = nowLineRef.current;
    const crosshair = crosshairRef.current;
    const crosshairLine = crosshairLineRef.current;
    const leftJaw = leftJawRef.current;
    const rightJaw = rightJawRef.current;
    const nowHud = nowHudRef.current;
    const nowLabel = nowLabelRef.current;
    const caliper = caliperRef.current;
    const caliperSizer = caliperSizerRef.current;
    const viewedLabel = viewedLabelRef.current;
    const headerStrip = headerRef.current;
    if (
      host === null ||
      canvas === null ||
      nowHalo === null ||
      nowLine === null ||
      crosshair === null ||
      crosshairLine === null ||
      leftJaw === null ||
      rightJaw === null ||
      nowHud === null ||
      nowLabel === null ||
      caliper === null ||
      caliperSizer === null ||
      viewedLabel === null ||
      headerStrip === null
    ) {
      throw new Error("Calendar viewport nodes are missing");
    }

    let widestPillPx = widestTickPill(requireContext(canvas));
    let caliperWidth = caliper.offsetWidth;
    const paint = () => {
      const colors = readCalendarColors(host);
      if (colors === null) {
        return;
      }
      const sceneNodes: SceneNodes = {
        canvas,
        nowLines: [nowHalo, nowLine],
        crosshair: {
          overlay: crosshair,
          line: crosshairLine,
          leftJaw,
          rightJaw,
          caliperWidth: () => caliperWidth,
        },
        nowPill: nowHud,
        nowLabel,
        caliper,
        caliperSizer,
        viewedLabel,
        headerNodes: headerNodesRef.current,
        cardNodes: cardNodesRef.current,
      };
      paintScene(
        camera,
        sceneNodes,
        bufferRef.current,
        widestPillPx,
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
      camera.resize(host.clientWidth, host.clientHeight, {
        left: headerStrip.offsetLeft,
        height: headerStrip.offsetHeight,
      });
    };
    resize();
    const observer = new ResizeObserver(() => {
      resize();
    });
    observer.observe(host);
    observer.observe(headerStrip);
    const caliperObserver = new ResizeObserver(() => {
      caliperWidth = caliper.offsetWidth;
      paint();
    });
    caliperObserver.observe(caliper);

    // Canvas text painted before the web font arrives keeps the fallback face.
    // WebKit can settle `ready` before it requests a face only canvas uses, and
    // may skip `loadingdone`, so each face is also loaded by name.
    const repaintWithFonts = () => {
      if (paintRef.current === paint) {
        widestPillPx = widestTickPill(requireContext(canvas));
        paint();
      }
    };
    document.fonts.addEventListener("loadingdone", repaintWithFonts);
    void document.fonts.ready.then(repaintWithFonts);
    for (const font of Object.values(TICK_FONTS)) {
      document.fonts.load(font).then(repaintWithFonts, repaintWithFonts);
    }

    const clock = window.setInterval(() => {
      camera.setNow(Date.now());
    }, LIVE_CLOCK_MS);

    const unsubscribe = camera.subscribe(() => {
      paint();
    });
    const unsubscribeFromTheme = subscribeToTheme(paint);
    const unsubscribeFromLatch = camera.subscribeToLatch(() => {
      setLatch(camera.getSnapshot().latch);
    });
    paint();

    const localPoint = (event: PointerEvent) => {
      const box = host.getBoundingClientRect();
      return { x: event.clientX - box.left, y: event.clientY - box.top };
    };

    let tap: Tap | null = null;
    const onPointerDown = (event: PointerEvent) => {
      if (
        event.target instanceof Element &&
        event.target.closest(".wt-now-hud") !== null
      ) {
        return;
      }
      const target =
        event.target instanceof Element
          ? event.target.closest(
              "[data-new-cycle], [data-cycle-goal], [data-cycle-card]",
            )
          : null;
      tap =
        tap === null &&
        event.isPrimary &&
        event.button === 0 &&
        target instanceof HTMLElement
          ? {
              pointerId: event.pointerId,
              x: event.clientX,
              y: event.clientY,
              target,
            }
          : null;
      host.setPointerCapture(event.pointerId);
      const point = localPoint(event);
      camera.pointerDown(event.pointerId, point.x, point.y);
    };
    const onPointerMove = (event: PointerEvent) => {
      if (
        tap !== null &&
        tap.pointerId === event.pointerId &&
        Math.hypot(event.clientX - tap.x, event.clientY - tap.y) > TAP_SLOP_PX
      ) {
        tap = null;
      }
      const point = localPoint(event);
      camera.pointerMove(event.pointerId, point.x, point.y);
    };
    const onPointerUp = (event: PointerEvent) => {
      camera.pointerUp(event.pointerId);
      const finished = tap;
      tap = null;
      if (
        event.type === "pointerup" &&
        finished !== null &&
        finished.pointerId === event.pointerId
      ) {
        tapHandlerRef.current(finished.target);
      }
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
        event.timeStamp,
      );
    };

    host.addEventListener("pointerdown", onPointerDown);
    host.addEventListener("pointermove", onPointerMove);
    host.addEventListener("pointerup", onPointerUp);
    host.addEventListener("pointercancel", onPointerUp);
    host.addEventListener("wheel", onWheel, { passive: false });

    return () => {
      unsubscribe();
      unsubscribeFromTheme();
      unsubscribeFromLatch();
      camera.dispose();
      observer.disconnect();
      caliperObserver.disconnect();
      window.clearInterval(clock);
      document.fonts.removeEventListener("loadingdone", repaintWithFonts);
      host.removeEventListener("pointerdown", onPointerDown);
      host.removeEventListener("pointermove", onPointerMove);
      host.removeEventListener("pointerup", onPointerUp);
      host.removeEventListener("pointercancel", onPointerUp);
      host.removeEventListener("wheel", onWheel);
      paintRef.current = null;
      cameraRef.current = null;
    };
  }, []);

  useLayoutEffect(() => {
    const from = displayedLayoutRef.current;
    const reduce = mediaMatches(REDUCED_MOTION_QUERY) || (peek > 0 && peek < 1);
    const unchanged =
      from.bands.length === targetLayout.bands.length &&
      from.bands.every((band, index) => {
        const next = targetLayout.bands[index];
        return (
          next !== undefined &&
          band.trackId === next.trackId &&
          band.contentLeft === next.contentLeft &&
          band.contentRight === next.contentRight
        );
      });
    if (reduce || unchanged) {
      setDisplayedLayout(targetLayout);
      return;
    }
    const started = performance.now();
    const step = (now: number) => {
      const raw = Math.min(1, (now - started) / 260);
      const eased = 1 - (1 - raw) ** 3;
      if (raw < 1) {
        setDisplayedLayout(interpolateScaleLayout(from, targetLayout, eased));
        morphFrameRef.current = requestAnimationFrame(step);
        return;
      }
      setDisplayedLayout(targetLayout);
    };
    morphFrameRef.current = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(morphFrameRef.current);
    };
  }, [peek, targetLayout]);

  useLayoutEffect(() => {
    const camera = cameraRef.current;
    if (camera === null) {
      return;
    }
    camera.setLayout(layout);
    if (surfaceRef.current === "focus") {
      camera.placeChronograph(chronographX0(props.chronograph, peek));
    }
  }, [layout, peek, props.chronograph]);

  useLayoutEffect(() => {
    const camera = cameraRef.current;
    if (camera === null) {
      return;
    }
    const previous = surfaceRef.current;
    surfaceRef.current = surface;
    if (surface === "focus") {
      if (previous !== "focus") {
        calendarViewRef.current = camera.rememberView();
      }
      camera.placeChronograph(chronographX0(props.chronograph, peek));
      return;
    }
    camera.clearChronograph();
    const saved = calendarViewRef.current;
    if (previous === "focus" && saved !== null) {
      camera.restoreView(saved);
      calendarViewRef.current = null;
    }
  }, [surface, peek, props.chronograph]);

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

  const createCycle = (track: TrackLayout) => {
    const contents = editor.current();
    const listing = contents.plans[track.plan];
    if (listing === undefined) {
      return;
    }
    const cycle = cycleIdIn(track.plan, editor.newId());
    const viewedMs = cameraRef.current?.getSnapshot().t0 ?? Date.now();
    const interval = freeInterval(
      tablesOf(contents, track.plan),
      track.track,
      track.scale,
      viewedMs,
      editingZone(listing.effectiveTimeZone),
    );
    const refused = editor.edit([
      planChange(
        track.plan,
        keepingScales(
          tablesOf(contents, track.plan),
          [track.track],
          [{ command: "addCycle", cycle, track: track.track, interval }],
        ),
      ),
    ]);
    if (refused === null) {
      editor.open({ kind: "cycle", plan: track.plan, cycle });
    }
  };

  const activate = (target: HTMLElement) => {
    const { newCycle, cycleGoal, cycleCard } = target.dataset;
    if (newCycle !== undefined) {
      const track = tracksById.get(newCycle);
      if (track !== undefined) {
        createCycle(track);
      }
      return;
    }
    const cycle =
      cycleCard ??
      target.closest<HTMLElement>("[data-cycle-card]")?.dataset.cycleCard;
    const membership =
      cycle === undefined ? undefined : membershipsByCycle.get(cycle);
    const track =
      membership === undefined ? undefined : tracksById.get(membership.track);
    if (cycle === undefined || track === undefined) {
      return;
    }
    editor.open(
      cycleGoal === undefined
        ? { kind: "cycle", plan: track.plan, cycle }
        : { kind: "goal", plan: track.plan, goal: cycleGoal },
    );
  };
  tapHandlerRef.current = activate;

  const onKeyboardClick = (event: MouseEvent<HTMLElement>) => {
    if (event.detail === 0) {
      const target = event.currentTarget.closest<HTMLElement>(
        "[data-new-cycle], [data-cycle-goal], [data-cycle-card]",
      );
      if (target !== null) {
        activate(target);
      }
    }
  };

  return (
    <div
      className="wt-calendar"
      ref={hostRef}
      data-empty={layout.bands.length === 0}
      data-surface={surface}
    >
      <canvas className="wt-calendar-canvas" ref={canvasRef} />
      <div className="wt-cycle-overlay" ref={overlayRef}>
        {model.cycles.map((cycle) => {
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
              data-visibility={
                track === undefined ? "show" : visibilityOf(track.plan)
              }
            >
              <span
                className="wt-cycle-accent"
                style={{ background: planAccentSolidVar(accent) }}
              />
              <h2 className="wt-cycle-title">
                <button
                  type="button"
                  className="wt-cycle-open"
                  onClick={onKeyboardClick}
                >
                  {new Date(
                    instantMs(cycle.interval.startTime),
                  ).toLocaleDateString("en-GB", {
                    day: "numeric",
                    month: "short",
                  })}
                </button>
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
              <span className="wt-cycle-left" />
              <ul className="wt-cycle-items">
                {cycleGoals.map((goal) => (
                  <li key={goal.goal}>
                    <button
                      type="button"
                      className="wt-cycle-goal"
                      data-cycle-goal={goal.goal}
                      onClick={onKeyboardClick}
                    >
                      {goal.title}
                    </button>
                  </li>
                ))}
              </ul>
            </article>
          );
        })}
      </div>
      <svg className="wt-crosshair" ref={crosshairRef} aria-hidden="true">
        <line className="wt-crosshair-line" ref={crosshairLineRef} />
        <use
          className="wt-crosshair-jaw"
          data-side="left"
          ref={leftJawRef}
          href={iconHref("caliper-jaw")}
          width={CROSSHAIR_JAW_WIDTH_PX}
          height={CROSSHAIR_JAW_HEIGHT_PX}
        />
        <use
          className="wt-crosshair-jaw"
          data-side="right"
          ref={rightJawRef}
          href={iconHref("caliper-jaw")}
          width={CROSSHAIR_JAW_WIDTH_PX}
          height={CROSSHAIR_JAW_HEIGHT_PX}
        />
      </svg>
      <svg className="wt-now-overlay" aria-hidden="true">
        <polyline className="wt-now-halo" ref={nowHaloRef} />
        <polyline className="wt-now-line" ref={nowLineRef} />
      </svg>
      <div className="wt-track-headers" ref={headerRef}>
        {tracks.map((track) => {
          const plan = plansById.get(track.plan);
          const accent = accentsByPlan.get(track.plan) ?? "slate";
          const innermost = tracks.every((entry) => entry.order <= track.order);
          return (
            <header
              key={track.track}
              className="wt-track-header"
              data-track-header={track.track}
              data-visibility={visibilityOf(track.plan)}
              data-innermost={innermost}
            >
              <span
                className="wt-plan-dot"
                style={{ background: planAccentSolidVar(accent) }}
              />
              <span className="wt-track-name">
                {plan === undefined ? track.track : plan.name}
              </span>
              <span className="wt-track-scale">
                {surface === "focus"
                  ? innermost
                    ? `· ${scaleGlyph(track.scale)}`
                    : scaleGlyph(track.scale)
                  : scaleLabel(track.scale)}
              </span>
              {surface === "calendar" ? (
                <button
                  type="button"
                  className="wt-new-cycle"
                  data-new-cycle={track.track}
                  aria-label="New cycle"
                  title="New cycle"
                  onClick={onKeyboardClick}
                >
                  <Icon name="plus" sizePx={11} />
                </button>
              ) : null}
            </header>
          );
        })}
      </div>
      {allPlansHidden ? (
        <p className="wt-calendar-hidden">All plans hidden</p>
      ) : null}
      <div className="wt-caliper" ref={caliperRef} data-latch={latch}>
        <CaliperJaw side="left" />
        <span
          className="wt-instant-pill wt-caliper-sizer"
          aria-hidden="true"
          ref={caliperSizerRef}
        />
        <span className="wt-instant-pill wt-viewed-pill">
          <span className="wt-visually-hidden">Viewed time </span>
          <span ref={viewedLabelRef} />
        </span>
        <CaliperJaw side="right" />
      </div>
      <span className="wt-visually-hidden" id={LATCH_STATUS_ID} role="status">
        {latch === "open" ? "Not following live time" : "Following live time"}
      </span>
      <button
        type="button"
        className="wt-now-hud"
        aria-describedby={LATCH_STATUS_ID}
        aria-keyshortcuts="Escape"
        ref={nowHudRef}
        onPointerDown={(event) => {
          event.stopPropagation();
        }}
        onClick={() => {
          const camera = cameraRef.current;
          if (camera !== null) {
            camera.latchToNow(
              mediaMatches(REDUCED_MOTION_QUERY) ? "instant" : "spring",
            );
          }
        }}
        onKeyDown={(event) => {
          const camera = cameraRef.current;
          if (event.key === "Escape" && camera !== null) {
            camera.releaseNow();
          }
        }}
      >
        <NowArrow />
        <span className="wt-instant-pill wt-now-pill" ref={nowLabelRef} />
      </button>
    </div>
  );
}
