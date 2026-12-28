import { type RefObject, useRef } from "react";
import {
  clampTrayWidth,
  TRAY_MAX_WIDTH,
  TRAY_MIN_WIDTH,
  useTrayPreferences,
} from "../preferences/ViewPreferences.tsx";

export function TrayResizeHandle(props: {
  readonly trayId: string;
  readonly workspaceRef: RefObject<HTMLDivElement | null>;
  readonly trayRef: RefObject<HTMLElement | null>;
  readonly resizing: boolean;
  readonly onResizing: (resizing: boolean) => void;
}) {
  const { tray, setTray, previewTray } = useTrayPreferences();
  const { trayId, workspaceRef, trayRef, resizing } = props;
  const setResizing = props.onResizing;
  const dragRef = useRef<{
    readonly pointer: number;
    readonly startX: number;
    readonly startWidth: number;
    width: number;
  } | null>(null);

  const finishResize = (pointer: number) => {
    const drag = dragRef.current;
    if (drag === null || drag.pointer !== pointer) {
      return;
    }
    dragRef.current = null;
    setResizing(false);
    setTray((current) => ({ ...current, width: drag.width }));
  };

  return (
    <hr
      className="wt-tray-divider"
      data-resizing={resizing}
      aria-label="Resize Backlog"
      aria-orientation="vertical"
      aria-controls={trayId}
      aria-valuemin={TRAY_MIN_WIDTH}
      aria-valuemax={TRAY_MAX_WIDTH}
      aria-valuenow={tray.width}
      tabIndex={0}
      onPointerDown={(event) => {
        if (event.button !== 0) {
          return;
        }
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        const width =
          trayRef.current?.getBoundingClientRect().width ?? tray.width;
        dragRef.current = {
          pointer: event.pointerId,
          startX: event.clientX,
          startWidth: width,
          width: tray.width,
        };
        setResizing(true);
      }}
      onPointerMove={(event) => {
        const drag = dragRef.current;
        if (drag === null || drag.pointer !== event.pointerId) {
          return;
        }
        const available =
          (workspaceRef.current?.clientWidth ?? window.innerWidth) - 320;
        const width = clampTrayWidth(
          Math.min(available, drag.startWidth + drag.startX - event.clientX),
        );
        drag.width = width;
        previewTray((current) => ({ ...current, width }));
      }}
      onPointerUp={(event) => {
        finishResize(event.pointerId);
      }}
      onPointerCancel={(event) => {
        finishResize(event.pointerId);
      }}
      onLostPointerCapture={(event) => {
        finishResize(event.pointerId);
      }}
      onKeyDown={(event) => {
        const available =
          (workspaceRef.current?.clientWidth ?? window.innerWidth) - 320;
        let width: number | null = null;
        if (event.key === "ArrowLeft") {
          width = tray.width + 16;
        } else if (event.key === "ArrowRight") {
          width = tray.width - 16;
        } else if (event.key === "Home") {
          width = TRAY_MIN_WIDTH;
        } else if (event.key === "End") {
          width = TRAY_MAX_WIDTH;
        }
        if (width !== null) {
          event.preventDefault();
          const next = clampTrayWidth(Math.min(available, width));
          setTray((current) => ({ ...current, width: next }));
        }
      }}
    />
  );
}
