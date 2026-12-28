import { type ReactNode, useState } from "react";
import { Icon } from "../../Icon.tsx";
import type {
  AccountOutcome,
  Credentials,
  ProtocolClient,
} from "../../protocol/client.ts";
import {
  type AccountProblem,
  invalidFields,
  missingFields,
} from "../accountProblem.ts";
import { AccountForm } from "./AccountForm.tsx";
import { PasswordField, TextField } from "./fields.tsx";
import { useSubmission } from "./useSubmission.ts";

function NoticeCard(props: {
  readonly title: string;
  readonly onDismiss: () => void;
  readonly children: ReactNode;
}) {
  return (
    <section className="wt-session-notice" aria-label={props.title}>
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
  readonly logIn: (credentials: Credentials) => Promise<AccountOutcome>;
  readonly onUseAnotherAccount: () => void;
  readonly onDismiss: () => void;
}) {
  const { username } = props;
  const submission = useSubmission([]);
  const [password, setPassword] = useState("");
  return (
    <NoticeCard title="Session expired" onDismiss={props.onDismiss}>
      <AccountForm
        submission={submission}
        submitLabel="Log in"
        isFocusedFirst={false}
        check={() => missingFields({ password })}
        onSubmit={() => {
          submission.run(
            () => props.logIn({ username, password }),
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

export type EmailVerification = {
  /** The account it is for. No other account may see the address. */
  readonly username: string;
  readonly email: string;
  readonly isSent: boolean;
  readonly problem: AccountProblem | null;
};

export function EmailVerificationCard(props: {
  readonly verification: EmailVerification;
  readonly requestEmailChange: ProtocolClient["requestEmailChange"];
  readonly onDismiss: () => void;
}) {
  const { verification } = props;
  const submission = useSubmission(
    verification.problem === null ? [] : [verification.problem],
  );
  const [text, setText] = useState(verification.email);
  const [isSent, setIsSent] = useState(verification.isSent);
  const email = text.trim();
  return (
    <NoticeCard title="Verify your email" onDismiss={props.onDismiss}>
      {isSent ? (
        <p role="status">
          Verification link sent to <strong>{email}</strong>
        </p>
      ) : (
        <AccountForm
          submission={submission}
          submitLabel="Send link"
          isFocusedFirst={false}
          check={() => invalidFields({ email })}
          onSubmit={() => {
            submission.run(
              () => props.requestEmailChange(email),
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
            value={text}
            onChange={setText}
          />
        </AccountForm>
      )}
    </NoticeCard>
  );
}
