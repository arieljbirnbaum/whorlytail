import { type ReactNode, useEffect, useRef, useState } from "react";
import { Icon } from "../Icon.tsx";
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
  useEffect(() => {
    const previous = document.activeElement;
    cancelRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onCancel();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      if (previous instanceof HTMLElement && previous.isConnected) {
        previous.focus();
      }
    };
  }, [onCancel]);
  return (
    <div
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
  readonly kind: "goal" | "cycle" | "plan";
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
  const cancelRef = useRef(() => {
    setIsConfirming(false);
  });

  useEffect(() => {
    const previous = document.activeElement;
    const panel = panelRef.current;
    if (panel !== null && !panel.contains(document.activeElement)) {
      panel.focus({ preventScroll: true });
    }
    return () => {
      if (previous instanceof HTMLElement && previous.isConnected) {
        previous.focus({ preventScroll: true });
      }
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.key !== "Escape" ||
        event.defaultPrevented ||
        event.isComposing ||
        document.querySelector("dialog[open], :popover-open") !== null
      ) {
        return;
      }
      event.preventDefault();
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
      onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [onClose]);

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
        data-kind={props.kind}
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
              ? cancelRef.current
              : props.onConfirmationCancel
          }
        />
      )}
    </div>
  );
}
