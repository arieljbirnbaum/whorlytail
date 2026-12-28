import { useCallback, useEffect, useRef, useState } from "react";
import { Icon } from "../../Icon.tsx";
import { NEW_PASSWORD_FORM } from "../accountForms.ts";
import type { AccountService } from "../accountService.ts";
import { AccountForm, FormProblem } from "./AccountForm.tsx";
import { PasswordField, PasswordStrengthMeter } from "./fields.tsx";
import { useSubmission } from "./useSubmission.ts";

/** What a mailed link opens. A used or expired one can't be tried again. */

export function NewPasswordCard(props: {
  readonly token: string;
  readonly completePasswordReset: AccountService["completePasswordReset"];
  readonly onDone: () => void;
}) {
  const { token } = props;
  const submission = useSubmission([]);
  const [password, setPassword] = useState("");
  const [isDone, setIsDone] = useState(false);
  if (isDone) {
    return (
      <div className="wt-session-card">
        <div role="status">
          <h1>Password changed</h1>
        </div>
        <button
          type="button"
          className="wt-button"
          data-kind="primary"
          onClick={props.onDone}
        >
          Log in
        </button>
      </div>
    );
  }
  return (
    <div className="wt-session-card">
      <h1>Choose a new password</h1>
      <AccountForm
        submission={submission}
        submitLabel="Set password"
        isFocusedFirst
        onSubmit={() => {
          submission.submit(
            NEW_PASSWORD_FORM,
            { password },
            ({ password: newPassword }) =>
              props.completePasswordReset({ token, newPassword }),
            () => {
              setIsDone(true);
            },
          );
        }}
      >
        <div>
          <PasswordField
            label="New password"
            autoComplete="new-password"
            submission={submission}
            value={password}
            onChange={setPassword}
          />
          <PasswordStrengthMeter password={password} personal={[]} />
        </div>
      </AccountForm>
      <button type="button" className="wt-link" onClick={props.onDone}>
        <Icon name="back" sizePx={12} />
        Back to log in
      </button>
    </div>
  );
}

export function VerifyEmailCard(props: {
  readonly token: string;
  readonly verifyEmail: AccountService["verifyEmail"];
  /** Null unless a session could ask for another link. */
  readonly onRequestNewLink: (() => void) | null;
  readonly onDone: () => void;
}) {
  const { token, verifyEmail } = props;
  const [isVerified, setIsVerified] = useState(false);
  const submission = useSubmission([]);
  const { isRunning, problems, run } = submission;

  const verify = useCallback(() => {
    run(
      () => verifyEmail(token),
      () => {
        setIsVerified(true);
      },
    );
  }, [run, verifyEmail, token]);

  const hasStarted = useRef(false);
  useEffect(() => {
    if (!hasStarted.current) {
      hasStarted.current = true;
      verify();
    }
  }, [verify]);

  if (isVerified) {
    return (
      <div className="wt-session-card">
        <div role="status">
          <h1>Email verified</h1>
        </div>
        <button
          type="button"
          className="wt-button"
          data-kind="primary"
          onClick={props.onDone}
        >
          Continue
        </button>
      </div>
    );
  }
  if (problems.some(({ kind }) => kind === "linkUnusable")) {
    return (
      <div className="wt-session-card">
        <h1>Email not verified</h1>
        <FormProblem submission={submission} />
        {props.onRequestNewLink === null ? null : (
          <button
            type="button"
            className="wt-button"
            data-kind="primary"
            onClick={props.onRequestNewLink}
          >
            Send a new link
          </button>
        )}
        <button type="button" className="wt-link" onClick={props.onDone}>
          Continue
        </button>
      </div>
    );
  }
  return isRunning || problems.length === 0 ? (
    <div className="wt-session-card">
      <div role="status">
        <h1>Verifying your email…</h1>
      </div>
    </div>
  ) : (
    <div className="wt-session-card">
      <h1>Email not verified</h1>
      <AccountForm
        submission={submission}
        submitLabel="Try again"
        isFocusedFirst={false}
        onSubmit={verify}
      >
        {null}
      </AccountForm>
      <button type="button" className="wt-link" onClick={props.onDone}>
        Continue
      </button>
    </div>
  );
}
