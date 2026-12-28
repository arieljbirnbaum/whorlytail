import { type ReactNode, useState } from "react";
import { Icon } from "../../Icon.tsx";
import type { Registration } from "../../protocol/client.ts";
import {
  LOG_IN_FORM,
  RESET_REQUEST_FORM,
  SIGN_UP_FORM,
} from "../accountForms.ts";
import type { AccountProblem } from "../accountProblem.ts";
import type { AccountService } from "../accountService.ts";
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
    readonly logIn: AccountService["logIn"];
    readonly onForgotPassword: () => void;
  },
) {
  const submission = useSubmission([]);
  const [password, setPassword] = useState("");
  return (
    <>
      <AccountForm
        submission={submission}
        submitLabel="Log in"
        isFocusedFirst={false}
        onSubmit={() => {
          submission.submit(
            LOG_IN_FORM,
            { username: props.username, password },
            props.logIn,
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

type SignUp = (
  registration: Registration,
  email: string,
) => Promise<AccountProblem | null>;

function SignUpForm(
  props: UsernameProps & { readonly signUp: SignUp; readonly nowMs: number },
) {
  const submission = useSubmission([]);
  const [ownZone] = useState(
    () => Intl.DateTimeFormat().resolvedOptions().timeZone,
  );
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [timeZone, setTimeZone] = useState(ownZone);
  const [invite, setInvite] = useState("");
  const { username } = props;
  return (
    <AccountForm
      submission={submission}
      submitLabel="Create account"
      isFocusedFirst={false}
      onSubmit={() => {
        submission.submit(
          SIGN_UP_FORM,
          { username, email, password, timeZone, invite },
          ({ email: address, ...registration }) =>
            props.signUp(registration, address),
          () => {},
        );
      }}
    >
      <TextField
        field="username"
        hint="a–z, 0–9, . _ -"
        submission={submission}
        value={username}
        onChange={props.onUsernameChange}
      />
      <TextField
        field="email"
        hint="For verification & recovery"
        submission={submission}
        value={email}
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
        <PasswordStrengthMeter
          password={password}
          personal={[username, email]}
        />
      </div>
      <TimeZoneField
        submission={submission}
        ownZone={ownZone}
        nowMs={props.nowMs}
        value={timeZone}
        onChange={setTimeZone}
      />
      <TextField
        field="invite"
        hint={null}
        submission={submission}
        value={invite}
        onChange={setInvite}
      />
    </AccountForm>
  );
}

function ResetRequestCard(
  props: UsernameProps & {
    readonly requestPasswordReset: AccountService["requestPasswordReset"];
    readonly onBack: () => void;
  },
) {
  const submission = useSubmission([]);
  const [isSent, setIsSent] = useState(false);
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
            onSubmit={() => {
              submission.submit(
                RESET_REQUEST_FORM,
                { username: props.username },
                ({ username }) => props.requestPasswordReset(username),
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
  readonly nowMs: number;
  readonly logIn: AccountService["logIn"];
  readonly signUp: SignUp;
  readonly requestPasswordReset: AccountService["requestPasswordReset"];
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
        <SignUpForm
          {...usernameProps}
          signUp={props.signUp}
          nowMs={props.nowMs}
        />
      )}
    </TabbedCard>
  );
}
