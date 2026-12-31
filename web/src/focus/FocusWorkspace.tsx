import {
  type PointerEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Icon } from "../Icon.tsx";
import { useWorkspaceEditor } from "../modals/WorkspaceEditor.tsx";
import { useSurface } from "../shell/surface.tsx";
import { cycleMembershipSelectors } from "../store/cycleMembershipsSlice.ts";
import { useAppSelector } from "../store/hooks.ts";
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
  type ChronographGeometry,
  chronographHostWidth,
  chronographLayoutWidth,
  chronographPeekedWidth,
  chronographRestingWidth,
  peekAfterRelease,
  unfinishedOffscreen,
} from "./chronographLayout.ts";
import { remarkCount } from "./cycleLog.ts";
import { FocusStream } from "./FocusStream.tsx";
import { useSharedFocusModel } from "./useFocusModel.tsx";
import "./focus.css";

export function FocusWorkspace(props: {
  readonly children: (chronograph: ChronographGeometry) => ReactNode;
}) {
  const { surface, peek, nowMs, setPeek } = useSurface();
  const editor = useWorkspaceEditor();
  const mobile = useMediaQuery(MOBILE_QUERY);
  const desktop = useMediaQuery(DESKTOP_QUERY);
  const viewportWidth = useViewportWidth();
  const model = useSharedFocusModel();
  const memberships = useAppSelector((state) =>
    cycleMembershipSelectors.selectAll(state.cycleMemberships),
  );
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

  const hostWidth =
    surface === "calendar"
      ? undefined
      : chronographHostWidth(
          viewportWidth,
          peek,
          chronographRestingWidth(mobile),
          chronographPeekedWidth(mobile),
        );

  const geometry = useMemo(
    () =>
      buildChronographLayout(
        model.tracks.map((track) => ({
          id: track.track,
          scale: track.scale,
          order: track.order,
        })),
        hostWidth ?? chronographLayoutWidth(mobile, peek),
        peek,
        mobile,
      ),
    [hostWidth, model.tracks, mobile, peek],
  );

  const pip = unfinishedOffscreen(geometry, model.unfinished, memberships);
  const logs = remarkCount(editor.contents);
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
            {pip && (!mobile || peek > 0) ? (
              <span className="wt-chronograph-pip" />
            ) : null}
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
              <span className="wt-cycle-log-handle-chevron">
                <Icon name="chevron" sizePx={12} />
              </span>
              <span className="wt-cycle-log-count">{logs}</span>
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
