import { type ReactNode, useState } from "react";
import { Icon } from "../../Icon.tsx";
import { EMAIL_FORM, LOG_IN_FORM } from "../accountForms.ts";
import type { AccountService, EmailVerification } from "../accountService.ts";
import { AccountForm } from "./AccountForm.tsx";
import { PasswordField, TextField } from "./fields.tsx";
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
  const { username } = props;
  const submission = useSubmission([]);
  const [password, setPassword] = useState("");
  return (
    <NoticeCard
      title="Session expired"
      className="wt-session-notice wt-session-expired"
      onDismiss={props.onDismiss}
    >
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
  return (
    <NoticeCard
      title="Verify your email"
      className="wt-session-notice"
      onDismiss={props.onDismiss}
    >
      {isSent ? (
        <p role="status">
          Verification link sent to <strong>{email.trim()}</strong>
        </p>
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
