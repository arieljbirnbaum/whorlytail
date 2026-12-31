import {
  type PointerEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { scaleLabel } from "../domain/scale.ts";
import { Icon } from "../Icon.tsx";
import { useWorkspaceEditor } from "../modals/WorkspaceEditor.tsx";
import { tablesOf } from "../replica/optimistic.ts";
import { morphDurationMs } from "../scene/board.ts";
import { cycleMembershipSelectors } from "../store/cycleMembershipsSlice.ts";
import { cycleSelectors } from "../store/cyclesSlice.ts";
import { goalSelectors } from "../store/goalsSlice.ts";
import { useAppSelector } from "../store/hooks.ts";
import { scheduleSelectors } from "../store/scheduleSlice.ts";
import { trackSelectors } from "../store/tracksSlice.ts";
import { useEscapeWhile } from "../ui/useEscape.ts";
import { CycleLog } from "./CycleLog.tsx";
import {
  buildChronographLayout,
  chronographHostWidth,
  peekAfterRelease,
} from "./chronographLayout.ts";
import { remarkCount } from "./cycleLog.ts";
import { FocusStream } from "./FocusStream.tsx";
import { buildFocusBoard, unfinishedCycleIds } from "./focusLanes.ts";
import { useSurface } from "./surface.tsx";
import "./focus.css";

const MOBILE = window.matchMedia("(max-width: 767px)");
const DESKTOP = window.matchMedia("(min-width: 1200px)");
const LIVE_CLOCK_MS = 1_000;

function subscribeMedia(
  query: MediaQueryList,
  onChange: () => void,
): () => void {
  query.addEventListener("change", onChange);
  return () => {
    query.removeEventListener("change", onChange);
  };
}

export function useLiveNow(enabled: boolean): number {
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    if (!enabled) {
      return;
    }
    setNowMs(Date.now());
    const clock = window.setInterval(() => {
      setNowMs(Date.now());
    }, LIVE_CLOCK_MS);
    return () => {
      window.clearInterval(clock);
    };
  }, [enabled]);
  return nowMs;
}

export function FocusWorkspace(props: { readonly children: ReactNode }) {
  const { surface, peek, setPeek } = useSurface();
  const nowMs = useLiveNow(surface === "focus");
  const editor = useWorkspaceEditor();
  const mobile = useSyncExternalStore(
    (onChange) => subscribeMedia(MOBILE, onChange),
    () => MOBILE.matches,
  );
  const desktop = useSyncExternalStore(
    (onChange) => subscribeMedia(DESKTOP, onChange),
    () => DESKTOP.matches,
  );
  const [logOpen, setLogOpen] = useState(desktop);
  const [composerFocus, setComposerFocus] = useState(false);
  const workspaceRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{
    readonly pointerId: number;
    readonly startX: number;
    readonly startPeek: number;
  } | null>(null);

  useEffect(() => {
    workspaceRef.current?.style.setProperty(
      "--wt-morph-ms",
      `${String(morphDurationMs())}ms`,
    );
  }, []);

  useEffect(() => {
    if (surface === "focus") {
      setLogOpen(desktop);
      setComposerFocus(false);
    }
  }, [desktop, surface]);

  const closePeek = useCallback(() => {
    setPeek(0);
  }, [setPeek]);
  useEscapeWhile(surface === "focus" && peek > 0, closePeek);
  useEscapeWhile(surface === "focus" && logOpen && !mobile && !desktop, () => {
    setLogOpen(false);
  });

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

  const board = useMemo(() => {
    const tracksById = new Map(tracks.map((track) => [track.track, track]));
    const membershipsByCycle = new Map(
      memberships.map((entry) => [entry.cycle, entry]),
    );
    const goalsById = new Map(goals.map((goal) => [goal.goal, goal]));
    const inputs = cycles.flatMap((cycle) => {
      const membership = membershipsByCycle.get(cycle.cycle);
      const track =
        membership === undefined ? undefined : tracksById.get(membership.track);
      if (track === undefined) {
        return [];
      }
      return [
        {
          cycle,
          plan: track.plan,
          track: track.track,
          review: tablesOf(editor.contents, track.plan).cycleReviews[
            cycle.cycle
          ],
        },
      ];
    });
    return {
      focus: buildFocusBoard(inputs, goalsById, schedule, nowMs),
      unfinished: unfinishedCycleIds(inputs, goalsById, schedule, nowMs),
    };
  }, [cycles, memberships, tracks, goals, schedule, editor.contents, nowMs]);

  const geometry = useMemo(
    () =>
      buildChronographLayout(
        tracks.map((track) => ({
          id: track.track,
          scale: track.scale,
          order: track.order,
        })),
        mobile ? 72 : 420,
        peek,
        mobile,
      ),
    [tracks, mobile, peek],
  );

  const restingWidth = mobile ? 56 : 420;
  const peekedWidth = mobile ? 320 : 720;
  const hostWidth =
    surface === "calendar"
      ? undefined
      : chronographHostWidth(
          typeof window === "undefined" ? 1440 : window.innerWidth,
          peek,
          restingWidth,
          peekedWidth,
        );

  const unfinishedOffscreen =
    geometry.spilledScale !== null && board.unfinished.size > 0;
  const logs = remarkCount(editor.contents);

  const onHandlePointerDown = (event: PointerEvent<HTMLButtonElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startPeek: peek,
    };
  };
  const onHandlePointerMove = (event: PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (drag === null || drag.pointerId !== event.pointerId) {
      return;
    }
    const next = Math.min(
      1,
      Math.max(0, drag.startPeek + (event.clientX - drag.startX) / 220),
    );
    setPeek(next);
  };
  const onHandlePointerUp = (event: PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    dragRef.current = null;
    if (drag === null || drag.pointerId !== event.pointerId) {
      return;
    }
    const moved = Math.abs(event.clientX - drag.startX) > 6;
    if (!moved) {
      setPeek(peek > 0 ? 0 : 1);
      return;
    }
    setPeek(peekAfterRelease(peek));
  };

  return (
    <div
      ref={workspaceRef}
      className="wt-focus-workspace"
      data-surface={surface}
      data-mobile={mobile}
      data-peek={peek > 0}
    >
      <div
        className="wt-chronograph-column"
        style={
          hostWidth === undefined
            ? undefined
            : { width: `${String(hostWidth)}px` }
        }
      >
        {props.children}
        {surface === "focus" ? (
          <>
            {geometry.spilledScale === null ? null : (
              <p className="wt-chronograph-spill">
                <span className="wt-chronograph-spill-chevron">
                  <Icon name="chevron" sizePx={11} />
                </span>
                {scaleLabel(geometry.spilledScale)}
              </p>
            )}
            <button
              type="button"
              className="wt-chronograph-handle"
              aria-label={peek > 0 ? "Close Chronograph" : "Open Chronograph"}
              aria-expanded={peek > 0}
              onPointerDown={onHandlePointerDown}
              onPointerMove={onHandlePointerMove}
              onPointerUp={onHandlePointerUp}
              onPointerCancel={onHandlePointerUp}
            >
              <span className="wt-chronograph-handle-chevron">
                <Icon name="chevron" sizePx={12} />
              </span>
              {unfinishedOffscreen ? (
                <span className="wt-chronograph-pip" />
              ) : null}
            </button>
          </>
        ) : null}
      </div>
      {surface === "focus" ? (
        <>
          {peek > 0 ? (
            <button
              type="button"
              className="wt-chronograph-scrim"
              aria-label="Close Chronograph"
              onClick={closePeek}
            />
          ) : null}
          <FocusStream nowMs={nowMs} />
          {mobile ? (
            <button
              type="button"
              className="wt-cycle-log-handle"
              aria-label="Open Cycle Log"
              aria-expanded={logOpen}
              onClick={() => {
                setComposerFocus(false);
                setLogOpen(!logOpen);
              }}
            >
              <span className="wt-cycle-log-handle-chevron">
                <Icon name="chevron" sizePx={12} />
              </span>
              <span className="wt-cycle-log-count">{logs}</span>
            </button>
          ) : (
            <button
              type="button"
              className="wt-cycle-log-rail-toggle"
              aria-label={logOpen ? "Collapse Cycle Log" : "Expand Cycle Log"}
              onClick={() => {
                setLogOpen(!logOpen);
              }}
            >
              <Icon name="chevron" sizePx={12} />
            </button>
          )}
          <CycleLog
            nowMs={nowMs}
            mobile={mobile}
            open={logOpen}
            composerFocus={composerFocus}
            onOpen={() => {
              setLogOpen(true);
            }}
            onClose={() => {
              setLogOpen(false);
              setComposerFocus(false);
            }}
          />
          {mobile ? (
            <button
              type="button"
              className="wt-quick-log"
              onClick={() => {
                setLogOpen(true);
                setComposerFocus(true);
              }}
            >
              <Icon name="log" sizePx={14} />
              Quick log
            </button>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

export function useFocusEmpty(nowMs: number): boolean {
  const editor = useWorkspaceEditor();
  const cycles = useAppSelector((state) =>
    cycleSelectors.selectAll(state.cycles),
  );
  const memberships = useAppSelector((state) =>
    cycleMembershipSelectors.selectAll(state.cycleMemberships),
  );
  const tracks = useAppSelector((state) =>
    trackSelectors.selectAll(state.tracks),
  );
  const goals = useAppSelector((state) => goalSelectors.selectAll(state.goals));
  const schedule = useAppSelector((state) =>
    scheduleSelectors.selectAll(state.schedule),
  );
  return useMemo(() => {
    const tracksById = new Map(tracks.map((track) => [track.track, track]));
    const membershipsByCycle = new Map(
      memberships.map((entry) => [entry.cycle, entry]),
    );
    const goalsById = new Map(goals.map((goal) => [goal.goal, goal]));
    const inputs = cycles.flatMap((cycle) => {
      const membership = membershipsByCycle.get(cycle.cycle);
      const track =
        membership === undefined ? undefined : tracksById.get(membership.track);
      if (track === undefined) {
        return [];
      }
      return [
        {
          cycle,
          plan: track.plan,
          track: track.track,
          review: tablesOf(editor.contents, track.plan).cycleReviews[
            cycle.cycle
          ],
        },
      ];
    });
    return buildFocusBoard(inputs, goalsById, schedule, nowMs).empty;
  }, [cycles, memberships, tracks, goals, schedule, editor.contents, nowMs]);
}
