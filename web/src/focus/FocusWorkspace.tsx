import {
  type PointerEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Icon } from "../Icon.tsx";
import { usePlanPreferences } from "../preferences/ViewPreferences.tsx";
import { useSurface } from "../shell/surface.tsx";
import { PEEK_DRAG_PX, TAP_SLOP_PX } from "../ui/pointer.ts";
import { useEscapeWhile } from "../ui/useEscape.ts";
import {
  DESKTOP_QUERY,
  MOBILE_QUERY,
  useMediaQuery,
} from "../ui/useMediaQuery.ts";
import { useViewportWidth } from "../ui/useViewportWidth.ts";
import { CycleLog } from "./CycleLog.tsx";
import {
  buildChronographLayout,
  CHRONOGRAPH_RESTING_MOBILE_PX,
  type ChronographGeometry,
  chronographHostWidth,
  chronographLayoutWidth,
  chronographPeekedWidth,
  chronographRestingWidth,
  peekAfterRelease,
  selectRestingRibbonTracks,
} from "./chronographLayout.ts";
import { FocusStream } from "./FocusStream.tsx";
import { cycleWindow } from "./focusLanes.ts";
import { useSharedFocusModel } from "./useFocusModel.tsx";
import "./focus.css";

export function FocusWorkspace(props: {
  readonly children: (chronograph: ChronographGeometry) => ReactNode;
}) {
  const { surface, peek, nowMs, setPeek } = useSurface();
  const mobile = useMediaQuery(MOBILE_QUERY);
  const desktop = useMediaQuery(DESKTOP_QUERY);
  const viewportWidth = useViewportWidth();
  const model = useSharedFocusModel();
  const { visibilityOf } = usePlanPreferences();
  const workspaceRef = useRef<HTMLDivElement | null>(null);
  const [workspaceWidth, setWorkspaceWidth] = useState(() => window.innerWidth);
  const [logOpen, setLogOpen] = useState(desktop);
  const [composerFocus, setComposerFocus] = useState(false);
  const dragRef = useRef<{
    readonly pointerId: number;
    readonly startX: number;
    readonly startPeek: number;
  } | null>(null);
  const draggedRef = useRef(false);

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

  useLayoutEffect(() => {
    const workspace = workspaceRef.current;
    if (workspace === null) {
      return;
    }
    const update = () => {
      setWorkspaceWidth(workspace.clientWidth);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(workspace);
    return () => {
      observer.disconnect();
    };
  }, []);

  const hostWidth =
    surface === "calendar"
      ? workspaceWidth
      : chronographHostWidth(
          viewportWidth,
          peek,
          chronographRestingWidth(mobile),
          chronographPeekedWidth(mobile),
        );

  const geometry = useMemo(() => {
    const ongoingKey = model.inputs
      .filter((input) => cycleWindow(input.cycle, nowMs) === "now")
      .map((input) => input.track)
      .join(",");
    const ongoing = new Set(
      ongoingKey.length === 0 ? [] : ongoingKey.split(","),
    );
    const choices = model.tracks.map((track) => ({
      id: track.track,
      scale: track.scale,
      order: track.order,
      dimmed: visibilityOf(track.plan) === "dim",
      ongoing: ongoing.has(track.track),
    }));
    const tracks =
      surface === "focus" && mobile && peek === 0
        ? selectRestingRibbonTracks(choices, CHRONOGRAPH_RESTING_MOBILE_PX)
        : choices.map((track) => ({
            id: track.id,
            scale: track.scale,
            order: track.order,
          }));
    return buildChronographLayout(
      tracks,
      hostWidth > 0 ? hostWidth : chronographLayoutWidth(mobile, peek),
      peek,
      mobile,
    );
  }, [
    hostWidth,
    mobile,
    model.inputs,
    model.tracks,
    nowMs,
    peek,
    surface,
    visibilityOf,
  ]);

  const showChronographHandle = mobile || peek > 0;

  const onHandlePointerDown = (event: PointerEvent<HTMLButtonElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    draggedRef.current = false;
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
    if (Math.abs(event.clientX - drag.startX) <= TAP_SLOP_PX) {
      return;
    }
    draggedRef.current = true;
    const next = Math.min(
      1,
      Math.max(
        0,
        drag.startPeek + (event.clientX - drag.startX) / PEEK_DRAG_PX,
      ),
    );
    setPeek(next);
  };
  const onHandlePointerUp = (event: PointerEvent<HTMLButtonElement>) => {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    const drag = dragRef.current;
    dragRef.current = null;
    if (drag === null || drag.pointerId !== event.pointerId) {
      return;
    }
    if (draggedRef.current) {
      setPeek(peekAfterRelease(peek));
    }
  };
  const onHandleClick = () => {
    if (draggedRef.current) {
      draggedRef.current = false;
      return;
    }
    setPeek(peek > 0 ? 0 : 1);
  };

  const canvas: ReactNode = props.children(geometry);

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
        style={{ width: `${String(Math.max(hostWidth, 1))}px` }}
      >
        {canvas}
        {surface === "focus" && showChronographHandle ? (
          <button
            type="button"
            className="wt-chronograph-handle"
            aria-label={peek > 0 ? "Close Chronograph" : "Open Chronograph"}
            aria-expanded={peek > 0}
            onPointerDown={onHandlePointerDown}
            onPointerMove={onHandlePointerMove}
            onPointerUp={onHandlePointerUp}
            onPointerCancel={onHandlePointerUp}
            onClick={onHandleClick}
          >
            <span className="wt-chronograph-handle-chevron">
              <Icon name="chevron" sizePx={12} />
            </span>
          </button>
        ) : null}
        {surface === "focus" && !mobile && peek === 0 ? (
          <button
            type="button"
            className="wt-visually-hidden"
            aria-label="Open Chronograph"
            aria-expanded={false}
            onClick={() => {
              setPeek(1);
            }}
          />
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
          <FocusStream board={model.board} />
          {mobile ? (
            <button
              type="button"
              className="wt-cycle-log-handle"
              aria-label="Open Cycle Log"
              aria-expanded={logOpen}
              onClick={() => {
                setComposerFocus(!logOpen);
                setLogOpen(!logOpen);
              }}
            >
              <Icon name="log" sizePx={16} />
              <span className="wt-cycle-log-handle-chevron">
                <Icon name="chevron" sizePx={12} />
              </span>
            </button>
          ) : logOpen ? null : (
            <button
              type="button"
              className="wt-cycle-log-rail-toggle"
              aria-label="Expand Cycle Log"
              onClick={() => {
                setLogOpen(true);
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
        </>
      ) : null}
    </div>
  );
}
