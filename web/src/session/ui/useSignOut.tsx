import { type ReactNode, useLayoutEffect, useState } from "react";
import { match } from "ts-pattern";
import { useAppSelector } from "../../store/hooks.ts";
import type { AccountService } from "../accountService.ts";
import { AccountForm } from "./AccountForm.tsx";
import { focusFirstVisible } from "./focus.ts";
import { type Submission, useSubmission } from "./useSubmission.ts";

type SignOutOrigin = "accountMenu" | "expiredSession";

function showModal(dialog: HTMLDialogElement | null): void {
  if (dialog !== null && !dialog.open) {
    dialog.showModal();
    dialog.querySelector<HTMLButtonElement>("[data-cancel]")?.focus();
  }
}

function restoreFocus(origin: SignOutOrigin): void {
  const accountTrigger = [".wt-account-trigger", ".wt-chrome-toggle"];
  focusFirstVisible(
    match(origin)
      .with("accountMenu", () => accountTrigger)
      .with("expiredSession", () => [
        ".wt-session-expired [data-switch-account]",
        ...accountTrigger,
      ])
      .exhaustive(),
  );
}

function SignOutDialog(props: {
  readonly origin: SignOutOrigin;
  readonly unsentCount: number;
  readonly submission: Submission;
  readonly onConfirm: () => void;
  readonly onClose: () => void;
}) {
  const { unsentCount } = props;
  const labels = match(props.origin)
    .with("accountMenu", () => ({
      name: "Sign out",
      title: "Sign out?",
      confirm: "Sign out",
    }))
    .with("expiredSession", () => ({
      name: "Switch accounts",
      title: "Switch accounts?",
      confirm: "Switch accounts",
    }))
    .exhaustive();
  return (
    <dialog
      ref={showModal}
      className="wt-dialog"
      aria-label={labels.name}
      onClose={props.onClose}
    >
      <h2>{labels.title}</h2>
      {unsentCount === 0 ? null : (
        <p>
          {unsentCount === 1
            ? "1 unsent edit will be lost."
            : `${unsentCount} unsent edits will be lost.`}
        </p>
      )}
      <AccountForm
        submission={props.submission}
        submitLabel={labels.confirm}
        isFocusedFirst={false}
        onSubmit={props.onConfirm}
      >
        {null}
      </AccountForm>
      <button
        type="button"
        className="wt-button"
        data-kind="secondary"
        data-cancel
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
  readonly switchAccounts: () => void;
  readonly dialog: ReactNode;
};

export function useSignOut(signOut: AccountService["signOut"]): SignOut {
  const submission = useSubmission([]);
  const [isConfirming, setIsConfirming] = useState(false);
  const [origin, setOrigin] = useState<SignOutOrigin>("accountMenu");
  const [closed, setClosed] = useState<{
    readonly origin: SignOutOrigin;
  } | null>(null);
  const unsentCount = useAppSelector(
    ({ sync }) =>
      sync.pendingCount + sync.unreadableEditCount + sync.conflicts.length,
  );
  useLayoutEffect(() => {
    if (closed !== null) {
      restoreFocus(closed.origin);
    }
  }, [closed]);
  /** Edits made since the user was asked, in any tab, make it ask again. */
  const signOutLosing = (discardableEditCount: number): void => {
    submission.run(
      async () => {
        const result = await signOut(discardableEditCount);
        if (result.kind === "unsentEdits") {
          setIsConfirming(true);
        }
        return result.kind === "failed" ? result.problem : null;
      },
      () => {},
    );
  };
  const request = (next: SignOutOrigin): void => {
    setOrigin(next);
    if (unsentCount > 0) {
      setIsConfirming(true);
    } else {
      signOutLosing(0);
    }
  };
  return {
    request: () => {
      request("accountMenu");
    },
    switchAccounts: () => {
      request("expiredSession");
    },
    dialog:
      isConfirming || submission.problems.length > 0 ? (
        <SignOutDialog
          origin={origin}
          unsentCount={unsentCount}
          submission={submission}
          onConfirm={() => {
            signOutLosing(unsentCount);
          }}
          onClose={() => {
            setIsConfirming(false);
            submission.clear();
            setClosed({ origin });
          }}
        />
      ) : null,
  };
}
