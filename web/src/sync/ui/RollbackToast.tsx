import { useEffect } from "react";
import { Icon } from "../../Icon.tsx";
import type { Rollback } from "../syncState.ts";

const VISIBLE_MS = 10_000;

export function RollbackToast(props: {
  readonly rollback: Rollback;
  readonly onDismiss: () => void;
}) {
  const { rollback, onDismiss } = props;
  useEffect(() => {
    const timer = setTimeout(onDismiss, VISIBLE_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [onDismiss]);
  return (
    <div className="wt-rollback-toast">
      <Icon name="undo" sizePx={16} />
      <p>
        <strong>Undone: {rollback.subject}</strong>
        <span>{rollback.reason}</span>
      </p>
      <button
        type="button"
        className="wt-rollback-dismiss"
        aria-label="Dismiss"
        onClick={onDismiss}
      >
        <Icon name="close" sizePx={14} />
      </button>
    </div>
  );
}
