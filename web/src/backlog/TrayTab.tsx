import type { KeyboardEvent, Ref } from "react";
import { Icon } from "../Icon.tsx";

export function TrayTab(props: {
  readonly ref: Ref<HTMLButtonElement>;
  readonly trayId: string;
  readonly label: string;
  readonly isOpen: boolean;
  readonly beacon: boolean;
  readonly onToggle: () => void;
  readonly onKeyDown: (event: KeyboardEvent) => void;
}) {
  return (
    <button
      ref={props.ref}
      type="button"
      className={props.beacon ? "wt-tray-tab wt-beacon" : "wt-tray-tab"}
      aria-label={props.label}
      title={props.label}
      aria-expanded={props.isOpen}
      aria-controls={props.trayId}
      onClick={props.onToggle}
      onKeyDown={props.onKeyDown}
    >
      <Icon name="tray" sizePx={18} />
      <span className="wt-tray-tab-chevron">
        <Icon name="chevron" sizePx={12} />
      </span>
    </button>
  );
}
