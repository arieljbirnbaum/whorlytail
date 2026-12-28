import { type ReactNode, useEffect, useState } from "react";
import { Icon } from "../../Icon.tsx";
import { useAppSelector } from "../../store/hooks.ts";
import { EMAIL_FORM, LOG_IN_FORM } from "../accountForms.ts";
import type { AccountService, EmailVerification } from "../accountService.ts";
import { AccountForm, FormProblem } from "./AccountForm.tsx";
import { PasswordField, TextField } from "./fields.tsx";
import { focusFirstVisible } from "./focus.ts";
import { useSubmission } from "./useSubmission.ts";

function NoticeCard(props: {
  readonly title: string;
  readonly className: string;
  readonly onDismiss: () => void;
  readonly children: ReactNode;
}) {
  return (
    <section className={props.className} aria-label={props.title}>
      <header>
        <h2>{props.title}</h2>
        <button
          type="button"
          className="wt-rollback-dismiss"
          aria-label="Dismiss"
          onClick={props.onDismiss}
        >
          <Icon name="close" sizePx={14} />
        </button>
      </header>
      {props.children}
    </section>
  );
}

/** For an expired session. The account's data and unsent edits stay. */
export function SignInAgainCard(props: {
  readonly username: string;
  readonly logIn: AccountService["logIn"];
  readonly onUseAnotherAccount: () => void;
  readonly onDismiss: () => void;
}) {
  const { username, onDismiss } = props;
  const submission = useSubmission([]);
  const [password, setPassword] = useState("");
  const unsentCount = useAppSelector(
    ({ sync }) =>
      sync.pendingCount + sync.unreadableEditCount + sync.conflicts.length,
  );
  useEffect(() => {
    const dismiss = (event: KeyboardEvent): void => {
      if (
        event.key !== "Escape" ||
        event.isComposing ||
        event.defaultPrevented ||
        document.querySelector(
          'dialog[open]:not(.wt-tray), dialog.wt-tray[aria-modal="true"], :popover-open',
        ) !== null
      ) {
        return;
      }
      event.preventDefault();
      onDismiss();
      focusFirstVisible([".wt-sync-pill .wt-sync-action", ".wt-chrome-toggle"]);
    };
    document.addEventListener("keydown", dismiss);
    return () => {
      document.removeEventListener("keydown", dismiss);
    };
  }, [onDismiss]);
  return (
    <NoticeCard
      title="Session expired"
      className="wt-session-notice wt-session-expired"
      onDismiss={props.onDismiss}
    >
      {unsentCount > 0 ? (
        <p>
          {unsentCount === 1
            ? "Your unsent edit is saved on this device."
            : "Your unsent edits are saved on this device."}
        </p>
      ) : null}
      <AccountForm
        submission={submission}
        submitLabel="Log in"
        isFocusedFirst={false}
        onSubmit={() => {
          submission.submit(
            LOG_IN_FORM,
            { username, password },
            props.logIn,
            () => {},
          );
        }}
      >
        <input
          type="hidden"
          name="username"
          autoComplete="username"
          value={username}
        />
        <PasswordField
          label={`Password for ${username}`}
          autoComplete="current-password"
          submission={submission}
          value={password}
          onChange={setPassword}
        />
      </AccountForm>
      <button
        type="button"
        className="wt-link"
        data-switch-account
        onClick={props.onUseAnotherAccount}
      >
        Use another account
      </button>
    </NoticeCard>
  );
}

export function EmailVerificationCard(props: {
  readonly verification: EmailVerification;
  readonly requestEmailChange: AccountService["requestEmailChange"];
  readonly onDismiss: () => void;
}) {
  const { verification } = props;
  const submission = useSubmission(
    verification.problem === null ? [] : [verification.problem],
  );
  const [email, setEmail] = useState(verification.email);
  const [isSent, setIsSent] = useState(verification.isSent);
  const [isResent, setIsResent] = useState(false);
  const isResendBlocked =
    submission.isRunning ||
    submission.problems.some(({ kind }) => kind === "rateLimited");
  const resendProblem = submission.problems.find(
    ({ kind }) => kind === "field",
  );
  return (
    <NoticeCard
      title="Verify your email"
      className="wt-session-notice"
      onDismiss={props.onDismiss}
    >
      {isSent ? (
        <>
          <p role="status">
            {isResent
              ? "New verification link sent to "
              : "Verification link sent to "}
            <strong>{email.trim()}</strong>
          </p>
          <FormProblem submission={submission} />
          {resendProblem?.kind === "field" ? (
            <p className="wt-field-problem" role="alert">
              {resendProblem.message}
            </p>
          ) : null}
          <button
            type="button"
            className="wt-link"
            aria-disabled={isResendBlocked}
            aria-busy={submission.isRunning}
            onClick={() => {
              if (!isResendBlocked) {
                setIsResent(false);
                submission.run(
                  () =>
                    props.requestEmailChange(
                      verification.username,
                      email.trim(),
                    ),
                  () => {
                    setIsResent(true);
                  },
                );
              }
            }}
          >
            Send a new link
          </button>
        </>
      ) : (
        <AccountForm
          submission={submission}
          submitLabel="Send link"
          isFocusedFirst={false}
          onSubmit={() => {
            submission.submit(
              EMAIL_FORM,
              { email },
              (values) =>
                props.requestEmailChange(verification.username, values.email),
              () => {
                setIsSent(true);
              },
            );
          }}
        >
          <TextField
            field="email"
            hint={null}
            submission={submission}
            value={email}
            onChange={setEmail}
          />
        </AccountForm>
      )}
    </NoticeCard>
  );
}
