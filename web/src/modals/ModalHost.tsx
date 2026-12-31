import { useEffect } from "react";
import { match } from "ts-pattern";
import { Icon } from "../Icon.tsx";
import { tablesOf } from "../replica/optimistic.ts";
import type { Deletion } from "../sync/editHistory.ts";
import { CycleModal } from "./CycleModal.tsx";
import { GoalModal } from "./GoalModal.tsx";
import "./modals.css";
import { PlanModal } from "./PlanModal.tsx";
import { useWorkspaceEditor } from "./WorkspaceEditor.tsx";

const DELETION_VISIBLE_MS = 8_000;

export function ModalHost() {
  const { target, contents, close } = useWorkspaceEditor();
  const listing = target === null ? undefined : contents.plans[target.plan];
  const tables = target === null ? null : tablesOf(contents, target.plan);
  const isMissing =
    target !== null &&
    (listing === undefined ||
      tables === null ||
      match(target)
        .with({ kind: "goal" }, ({ goal }) => tables.goals[goal] === undefined)
        .with(
          { kind: "cycle" },
          ({ cycle }) => tables.cycles[cycle] === undefined,
        )
        .with({ kind: "plan" }, () => false)
        .exhaustive());

  useEffect(() => {
    if (isMissing) {
      close();
    }
  }, [isMissing, close]);

  if (
    target === null ||
    listing === undefined ||
    tables === null ||
    isMissing
  ) {
    return null;
  }
  return match(target)
    .with({ kind: "goal" }, ({ goal }) => {
      const found = tables.goals[goal];
      return found === undefined ? null : (
        <GoalModal key={goal} listing={listing} goal={found} />
      );
    })
    .with({ kind: "cycle" }, ({ cycle }) => {
      const found = tables.cycles[cycle];
      return found === undefined ? null : (
        <CycleModal key={cycle} listing={listing} cycle={found} />
      );
    })
    .with({ kind: "plan" }, ({ plan }) => (
      <PlanModal key={plan} listing={listing} />
    ))
    .exhaustive();
}

function DeletionToast(props: {
  readonly deletion: Deletion;
  readonly onUndo: () => void;
  readonly onDismiss: () => void;
}) {
  const { onDismiss } = props;
  useEffect(() => {
    const timer = setTimeout(onDismiss, DELETION_VISIBLE_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [onDismiss]);
  return (
    <div className="wt-undo-toast" role="status">
      <span>{`Deleted "${props.deletion.title}"`}</span>
      <button
        type="button"
        className="wt-undo-toast-action"
        onClick={props.onUndo}
      >
        Undo
      </button>
    </div>
  );
}

export function UndoToast() {
  const { deletion, undoDeletion, dismissDeletion } = useWorkspaceEditor();
  return deletion === null ? null : (
    <DeletionToast
      key={deletion.id}
      deletion={deletion}
      onUndo={undoDeletion}
      onDismiss={dismissDeletion}
    />
  );
}

function flushFocusedField(): void {
  if (document.activeElement instanceof HTMLElement) {
    document.activeElement.blur();
  }
}

export function HistoryButtons() {
  const { canUndo, canRedo, undo, redo } = useWorkspaceEditor();
  return (
    <div className="wt-history">
      <button
        type="button"
        className="wt-history-button"
        aria-label="Undo"
        title="Undo"
        aria-keyshortcuts="Control+Z Meta+Z"
        disabled={!canUndo}
        onClick={() => {
          flushFocusedField();
          undo();
        }}
      >
        <Icon name="undo" sizePx={15} />
      </button>
      <button
        type="button"
        className="wt-history-button"
        aria-label="Redo"
        title="Redo"
        aria-keyshortcuts="Control+Shift+Z Meta+Shift+Z"
        disabled={!canRedo}
        onClick={() => {
          flushFocusedField();
          redo();
        }}
      >
        <Icon name="redo" sizePx={15} />
      </button>
    </div>
  );
}
