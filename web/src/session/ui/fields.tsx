import { type ReactNode, useEffect, useId, useState } from "react";
import { Icon } from "../../Icon.tsx";
import type { AccountField } from "../accountProblem.ts";
import { passwordRejection } from "../accountRules.ts";
import {
  loadPasswordChecks,
  type PasswordChecks,
  type PasswordStrength,
  type StrengthEstimator,
} from "../passwordStrength.ts";
import type { Submission } from "./useSubmission.ts";

type FieldProps = {
  readonly submission: Submission;
  readonly value: string;
  readonly onChange: (value: string) => void;
};

/** The attributes that tie an input to its label, hint and problem. */
export type InputLinks = {
  readonly id: string;
  readonly "aria-invalid": boolean;
  readonly "aria-describedby": string;
};

export function Field(props: {
  readonly field: AccountField;
  readonly label: string;
  readonly hint: ReactNode;
  readonly submission: Submission;
  readonly children: (links: InputLinks) => ReactNode;
}) {
  const id = useId();
  const hintId = `${id}-hint`;
  const problemId = `${id}-problem`;
  const problem = props.submission.problems.find(
    (candidate) =>
      candidate.kind === "field" && candidate.field === props.field,
  );
  return (
    <div className="wt-field">
      <div className="wt-field-heading">
        <label htmlFor={id}>{props.label}</label>
        {props.hint === null ? null : <span id={hintId}>{props.hint}</span>}
      </div>
      {props.children({
        id,
        "aria-invalid": problem !== undefined,
        "aria-describedby": `${hintId} ${problemId}`,
      })}
      {problem?.kind === "field" ? (
        <p id={problemId} className="wt-field-problem">
          {problem.message}
        </p>
      ) : null}
    </div>
  );
}

const TEXT_FIELDS = {
  username: { label: "Username", type: "text", autoComplete: "username" },
  email: { label: "Email", type: "email", autoComplete: "email" },
  invite: { label: "Invite code", type: "text", autoComplete: "off" },
};

export function TextField(
  props: FieldProps & {
    readonly field: keyof typeof TEXT_FIELDS;
    readonly hint: string | null;
  },
) {
  const { field, submission } = props;
  const { label, type, autoComplete } = TEXT_FIELDS[field];
  return (
    <Field
      field={field}
      label={label}
      hint={props.hint}
      submission={submission}
    >
      {(links) => (
        <input
          {...links}
          className="wt-input"
          name={field}
          type={type}
          autoComplete={autoComplete}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          value={props.value}
          onChange={(event) => {
            submission.forget(field);
            props.onChange(event.target.value);
          }}
        />
      )}
    </Field>
  );
}

function PasswordInput(
  props: FieldProps & {
    readonly label: string;
    readonly autoComplete: "current-password" | "new-password";
    readonly strength: ReactNode;
  },
) {
  const { submission } = props;
  const [isShown, setIsShown] = useState(false);
  return (
    <Field
      field="password"
      label={props.label}
      hint={props.strength}
      submission={submission}
    >
      {(links) => (
        <div className="wt-input-frame">
          <input
            {...links}
            className="wt-input"
            name="password"
            type={isShown ? "text" : "password"}
            autoComplete={props.autoComplete}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            value={props.value}
            onChange={(event) => {
              submission.forget("password");
              props.onChange(event.target.value);
            }}
          />
          <button
            type="button"
            className="wt-input-button"
            aria-label={isShown ? "Hide password" : "Show password"}
            onClick={() => {
              setIsShown(!isShown);
            }}
          >
            <Icon name={isShown ? "eye-hide" : "eye-show"} sizePx={16} />
          </button>
        </div>
      )}
    </Field>
  );
}

export function PasswordField(
  props: FieldProps & {
    readonly label: string;
    readonly autoComplete: "current-password";
  },
) {
  return <PasswordInput {...props} strength={null} />;
}

const STRENGTH_LEVELS: readonly PasswordStrength["level"][] = [1, 2, 3, 4];

const TOO_SHORT: PasswordStrength = { level: 1, label: "Too short" };

/** Null while there is nothing to judge, or nothing to judge it with. */
function strengthOf(
  password: string,
  personal: readonly string[],
  estimate: StrengthEstimator | null,
): PasswordStrength | null {
  if (password === "") {
    return null;
  }
  return passwordRejection(password) === "passwordTooShort"
    ? TOO_SHORT
    : (estimate?.(password, personal) ?? null);
}

export function NewPasswordField(
  props: FieldProps & {
    readonly label: string;
    readonly personal: readonly string[];
  },
) {
  const [checks, setChecks] = useState<PasswordChecks | null>(null);
  const [exposedPassword, setExposedPassword] = useState<string | null>(null);
  const password = props.value;
  useEffect(() => {
    let isActive = true;
    loadPasswordChecks().then(
      (loaded) => {
        if (isActive) {
          setChecks(loaded);
        }
      },
      (error: unknown) => {
        console.error("The password strength is unavailable", error);
      },
    );
    return () => {
      isActive = false;
    };
  }, []);
  useEffect(() => {
    if (checks === null || passwordRejection(password) !== null) {
      return;
    }
    let isActive = true;
    const timer = window.setTimeout(() => {
      void checks.isExposed(password).then((isExposed) => {
        if (isActive) {
          setExposedPassword(isExposed ? password : null);
        }
      });
    }, 500);
    return () => {
      isActive = false;
      window.clearTimeout(timer);
    };
  }, [checks, password]);
  const isExposed = password !== "" && exposedPassword === password;
  const estimated = strengthOf(
    password,
    props.personal,
    checks === null ? null : checks.estimate,
  );
  const strength: PasswordStrength | null = isExposed
    ? { level: 1, label: "Exposed in a breach" }
    : estimated;
  return (
    <div>
      <PasswordInput
        label={props.label}
        autoComplete="new-password"
        submission={props.submission}
        value={props.value}
        onChange={props.onChange}
        strength={
          <output
            className="wt-strength-label"
            aria-label="Password strength"
            data-level={strength?.level ?? 0}
            data-exposed={isExposed}
          >
            {strength?.label ?? ""}
          </output>
        }
      />
      <div
        className="wt-strength"
        data-level={strength?.level ?? 0}
        data-exposed={isExposed}
      >
        {STRENGTH_LEVELS.map((level) => (
          <span
            key={level}
            className="wt-strength-segment"
            data-filled={level <= (strength?.level ?? 0)}
          />
        ))}
      </div>
    </div>
  );
}
