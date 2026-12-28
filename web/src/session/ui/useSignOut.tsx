import { type ReactNode, useCallback, useState } from "react";
import { useAppSelector } from "../../store/hooks.ts";
import type { SignOutOutcome } from "../../sync/workspaceRepository.ts";
import { AccountForm } from "./AccountForm.tsx";
import { type Submission, useSubmission } from "./useSubmission.ts";

function showModal(dialog: HTMLDialogElement | null): void {
  if (dialog !== null && !dialog.open) {
    dialog.showModal();
  }
}

function SignOutDialog(props: {
  readonly unsentCount: number;
  readonly submission: Submission;
  readonly onConfirm: () => void;
  readonly onClose: () => void;
}) {
  const { unsentCount } = props;
  return (
    <dialog
      ref={showModal}
      className="wt-dialog"
      aria-label="Sign out"
      onClose={props.onClose}
    >
      <h2>Sign out?</h2>
      {unsentCount === 0 ? null : (
        <p>
          {unsentCount === 1
            ? "1 unsent edit will be lost."
            : `${unsentCount} unsent edits will be lost.`}
        </p>
      )}
      <AccountForm
        submission={props.submission}
        submitLabel="Sign out"
        isFocusedFirst={false}
        check={() => []}
        onSubmit={props.onConfirm}
      >
        {null}
      </AccountForm>
      <button
        type="button"
        className="wt-button"
        data-kind="secondary"
        onClick={props.onClose}
      >
        Cancel
      </button>
    </dialog>
  );
}

export type SignOut = {
  /** Signs out at once unless that would lose edits. */
  readonly request: () => void;
  readonly dialog: ReactNode;
};

export function useSignOut(signOut: () => Promise<SignOutOutcome>): SignOut {
  const submission = useSubmission([]);
  const [isConfirming, setIsConfirming] = useState(false);
  const unsentCount = useAppSelector(
    ({ sync }) =>
      sync.pendingCount + sync.unreadableEditCount + sync.conflicts.length,
  );
  const { run, refuse } = submission;
  const confirm = useCallback(() => {
    run(signOut, () => {});
  }, [run, signOut]);
  return {
    request: () => {
      if (unsentCount > 0) {
        setIsConfirming(true);
      } else {
        confirm();
      }
    },
    dialog:
      isConfirming || submission.problems.length > 0 ? (
        <SignOutDialog
          unsentCount={unsentCount}
          submission={submission}
          onConfirm={confirm}
          onClose={() => {
            setIsConfirming(false);
            refuse([]);
          }}
        />
      ) : null,
  };
}
