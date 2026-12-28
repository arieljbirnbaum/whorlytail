import { type ReactNode, useState } from "react";
import { Icon } from "../../Icon.tsx";
import type {
  AccountOutcome,
  Credentials,
  ProtocolClient,
  Registration,
} from "../../protocol/client.ts";
import { invalidFields, missingFields } from "../accountProblem.ts";
import { AccountForm } from "./AccountForm.tsx";
import { PasswordField, PasswordStrengthMeter, TextField } from "./fields.tsx";
import { TimeZoneField } from "./TimeZoneField.tsx";
import { useSubmission } from "./useSubmission.ts";

type UsernameProps = {
  readonly username: string;
  readonly onUsernameChange: (username: string) => void;
};

function LogInForm(
  props: UsernameProps & {
    readonly logIn: (credentials: Credentials) => Promise<AccountOutcome>;
    readonly onForgotPassword: () => void;
  },
) {
  const submission = useSubmission([]);
  const [password, setPassword] = useState("");
  const username = props.username.trim();
  return (
    <>
      <AccountForm
        submission={submission}
        submitLabel="Log in"
        isFocusedFirst={false}
        check={() => missingFields({ username, password })}
        onSubmit={() => {
          submission.run(
            () => props.logIn({ username, password }),
            () => {},
          );
        }}
      >
        <TextField
          field="username"
          hint={null}
          submission={submission}
          value={props.username}
          onChange={props.onUsernameChange}
        />
        <PasswordField
          label="Password"
          autoComplete="current-password"
          submission={submission}
          value={password}
          onChange={setPassword}
        />
      </AccountForm>
      <button
        type="button"
        className="wt-link"
        onClick={props.onForgotPassword}
      >
        Forgot password?
      </button>
    </>
  );
}

function SignUpForm(
  props: UsernameProps & {
    readonly signUp: (
      registration: Registration,
      email: string,
    ) => Promise<AccountOutcome>;
  },
) {
  const submission = useSubmission([]);
  const [ownZone] = useState(
    () => Intl.DateTimeFormat().resolvedOptions().timeZone,
  );
  const [nowMs] = useState(() => Date.now());
  const [emailText, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [timeZone, setTimeZone] = useState(ownZone);
  const [inviteText, setInvite] = useState("");
  const username = props.username.trim();
  const email = emailText.trim();
  const invite = inviteText.trim();
  return (
    <AccountForm
      submission={submission}
      submitLabel="Create account"
      isFocusedFirst={false}
      check={() =>
        invalidFields({ username, email, password, timeZone, invite })
      }
      onSubmit={() => {
        submission.run(
          () => props.signUp({ username, password, timeZone, invite }, email),
          () => {},
        );
      }}
    >
      <TextField
        field="username"
        hint="a–z, 0–9, . _ -"
        submission={submission}
        value={props.username}
        onChange={props.onUsernameChange}
      />
      <TextField
        field="email"
        hint="For verification & recovery"
        submission={submission}
        value={emailText}
        onChange={setEmail}
      />
      <div>
        <PasswordField
          label="Password"
          autoComplete="new-password"
          submission={submission}
          value={password}
          onChange={setPassword}
        />
        <PasswordStrengthMeter password={password} />
      </div>
      <TimeZoneField
        submission={submission}
        ownZone={ownZone}
        nowMs={nowMs}
        value={timeZone}
        onChange={setTimeZone}
      />
      <TextField
        field="invite"
        hint={null}
        submission={submission}
        value={inviteText}
        onChange={setInvite}
      />
    </AccountForm>
  );
}

function ResetRequestCard(
  props: UsernameProps & {
    readonly requestPasswordReset: ProtocolClient["requestPasswordReset"];
    readonly onBack: () => void;
  },
) {
  const submission = useSubmission([]);
  const [isSent, setIsSent] = useState(false);
  const username = props.username.trim();
  return (
    <div className="wt-session-card">
      <h1>Reset your password</h1>
      {isSent ? (
        <p role="status">
          If that account has a verified email, a reset link is on its way.
        </p>
      ) : (
        <>
          <p>We'll email you a link to pick a new password.</p>
          <AccountForm
            submission={submission}
            submitLabel="Send reset link"
            isFocusedFirst
            check={() => missingFields({ username })}
            onSubmit={() => {
              submission.run(
                () => props.requestPasswordReset(username),
                () => {
                  setIsSent(true);
                },
              );
            }}
          >
            <TextField
              field="username"
              hint={null}
              submission={submission}
              value={props.username}
              onChange={props.onUsernameChange}
            />
          </AccountForm>
        </>
      )}
      <button type="button" className="wt-link" onClick={props.onBack}>
        <Icon name="back" sizePx={12} />
        Back to log in
      </button>
    </div>
  );
}

type Tab = "logIn" | "signUp";

const TABS: readonly { readonly tab: Tab; readonly label: string }[] = [
  { tab: "logIn", label: "Log in" },
  { tab: "signUp", label: "Sign up" },
];

const PANEL_ID = "wt-session-panel";

function TabbedCard(props: {
  readonly selected: Tab;
  readonly onSelect: (tab: Tab) => void;
  readonly children: ReactNode;
}) {
  const { selected, onSelect } = props;
  const other = selected === "logIn" ? "signUp" : "logIn";
  return (
    <>
      <div className="wt-tabs" role="tablist" aria-label="Account">
        {TABS.map(({ tab, label }) => (
          <button
            key={tab}
            id={`wt-tab-${tab}`}
            type="button"
            role="tab"
            aria-selected={tab === selected}
            aria-controls={PANEL_ID}
            tabIndex={tab === selected ? 0 : -1}
            onClick={() => {
              onSelect(tab);
            }}
            onKeyDown={(event) => {
              if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
                onSelect(other);
                document.getElementById(`wt-tab-${other}`)?.focus();
              }
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <div
        id={PANEL_ID}
        className="wt-session-card"
        role="tabpanel"
        aria-labelledby={`wt-tab-${selected}`}
      >
        {props.children}
      </div>
    </>
  );
}

export function SignInCards(props: {
  readonly logIn: (credentials: Credentials) => Promise<AccountOutcome>;
  readonly signUp: (
    registration: Registration,
    email: string,
  ) => Promise<AccountOutcome>;
  readonly requestPasswordReset: ProtocolClient["requestPasswordReset"];
}) {
  const [view, setView] = useState<Tab | "resetPassword">("logIn");
  const [username, setUsername] = useState("");
  const usernameProps = { username, onUsernameChange: setUsername };
  if (view === "resetPassword") {
    return (
      <ResetRequestCard
        {...usernameProps}
        requestPasswordReset={props.requestPasswordReset}
        onBack={() => {
          setView("logIn");
        }}
      />
    );
  }
  return (
    <TabbedCard selected={view} onSelect={setView}>
      {view === "logIn" ? (
        <LogInForm
          {...usernameProps}
          logIn={props.logIn}
          onForgotPassword={() => {
            setView("resetPassword");
          }}
        />
      ) : (
        <SignUpForm {...usernameProps} signUp={props.signUp} />
      )}
    </TabbedCard>
  );
}
