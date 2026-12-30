import {
  type ReactNode,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Icon } from "../Icon.tsx";
import { useEscape } from "../ui/useEscape.ts";
import { IconButton } from "./controls.tsx";

export type DeleteAction =
  | {
      readonly tier: "instant";
      readonly label: string;
      readonly onDelete: () => void;
    }
  | {
      readonly tier: "cascading";
      readonly label: string;
      readonly confirmation: Confirmation;
    };

export type Confirmation = {
  readonly title: string;
  readonly blastRadius: string;
  readonly action: string;
  readonly onConfirm: () => void;
};

export function ConfirmDialog(props: {
  readonly confirmation: Confirmation;
  readonly onCancel: () => void;
}) {
  const { confirmation, onCancel } = props;
  const cancelRef = useRef<HTMLButtonElement | null>(null);
  const scrimRef = useRef<HTMLDivElement | null>(null);
  useEscape(onCancel);
  useLayoutEffect(() => {
    const previous = document.activeElement;
    const behind = scrimRef.current?.parentElement?.querySelector(".wt-modal");
    behind?.setAttribute("inert", "");
    cancelRef.current?.focus();
    return () => {
      behind?.removeAttribute("inert");
      if (previous instanceof HTMLElement && previous.isConnected) {
        previous.focus();
      }
    };
  }, []);
  return (
    <div
      ref={scrimRef}
      className="wt-confirm-scrim"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) {
          onCancel();
        }
      }}
    >
      <div
        className="wt-confirm"
        role="alertdialog"
        aria-modal="true"
        aria-label={confirmation.title}
      >
        <h2>
          <Icon name="warning" sizePx={16} />
          {confirmation.title}
        </h2>
        <p>{confirmation.blastRadius}</p>
        <div className="wt-confirm-actions">
          <button
            type="button"
            ref={cancelRef}
            className="wt-confirm-cancel"
            onClick={onCancel}
          >
            Cancel
          </button>
          <button
            type="button"
            className="wt-confirm-delete"
            onClick={confirmation.onConfirm}
          >
            {confirmation.action}
          </button>
        </div>
      </div>
    </div>
  );
}

export function ModalShell(props: {
  readonly label: string;
  readonly size: "regular" | "wide";
  readonly header: ReactNode;
  readonly deletion: DeleteAction;
  readonly confirmation: Confirmation | null;
  readonly onConfirmationCancel: () => void;
  readonly onClose: () => void;
  readonly children: ReactNode;
}) {
  const { onClose, deletion } = props;
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [isConfirming, setIsConfirming] = useState(false);
  const stopConfirming = useCallback(() => {
    setIsConfirming(false);
  }, []);

  useLayoutEffect(() => {
    const previous = document.activeElement;
    const panel = panelRef.current;
    const behind = document.querySelector(".wt-workspace");
    behind?.setAttribute("inert", "");
    if (panel !== null && !panel.contains(document.activeElement)) {
      panel.focus({ preventScroll: true });
    }
    return () => {
      behind?.removeAttribute("inert");
      if (previous instanceof HTMLElement && previous.isConnected) {
        previous.focus({ preventScroll: true });
      }
    };
  }, []);

  useEscape(() => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    onClose();
  });

  const confirmation =
    props.confirmation ??
    (isConfirming && deletion.tier === "cascading"
      ? deletion.confirmation
      : null);

  return (
    <div className="wt-modal-layer">
      <div
        className="wt-modal-scrim"
        aria-hidden="true"
        data-testid="modal-scrim"
        onClick={onClose}
      />
      <div
        ref={panelRef}
        className="wt-modal"
        data-size={props.size}
        role="dialog"
        aria-label={props.label}
        tabIndex={-1}
      >
        <header className="wt-modal-header">
          <div className="wt-modal-heading">{props.header}</div>
          <IconButton
            icon="close"
            label="Close"
            className="wt-modal-close"
            onClick={onClose}
          />
        </header>
        <div className="wt-modal-body">{props.children}</div>
        <footer className="wt-modal-footer">
          <IconButton
            icon="trash"
            label={deletion.label}
            className="wt-modal-delete"
            onClick={() => {
              const focused = document.activeElement;
              if (
                focused instanceof HTMLInputElement ||
                focused instanceof HTMLTextAreaElement
              ) {
                focused.blur();
              }
              if (deletion.tier === "instant") {
                deletion.onDelete();
              } else {
                setIsConfirming(true);
              }
            }}
          />
        </footer>
      </div>
      {confirmation === null ? null : (
        <ConfirmDialog
          confirmation={confirmation}
          onCancel={
            props.confirmation === null
              ? stopConfirming
              : props.onConfirmationCancel
          }
        />
      )}
    </div>
  );
}
