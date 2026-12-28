import { type ReactNode, useEffect, useId, useState } from "react";
import { Icon } from "../../Icon.tsx";
import type { AccountField } from "../accountProblem.ts";
import { passwordRejection } from "../accountRules.ts";
import {
  loadStrengthEstimator,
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
  readonly hint: string | null;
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

export function PasswordField(
  props: FieldProps & {
    readonly label: string;
    readonly autoComplete: "current-password" | "new-password";
  },
) {
  const { submission } = props;
  const [isShown, setIsShown] = useState(false);
  return (
    <Field
      field="password"
      label={props.label}
      hint={null}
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

export function PasswordStrengthMeter(props: {
  readonly password: string;
  readonly personal: readonly string[];
}) {
  const [estimate, setEstimate] = useState<StrengthEstimator | null>(null);
  useEffect(() => {
    loadStrengthEstimator().then(
      (loaded) => {
        setEstimate(() => loaded);
      },
      (error: unknown) => {
        console.error("The password strength is unavailable", error);
      },
    );
  }, []);
  const strength = strengthOf(props.password, props.personal, estimate);
  return (
    <div className="wt-strength" data-level={strength?.level ?? 0}>
      {STRENGTH_LEVELS.map((level) => (
        <span
          key={level}
          className="wt-strength-segment"
          data-filled={level <= (strength?.level ?? 0)}
        />
      ))}
      <output aria-label="Password strength">{strength?.label ?? ""}</output>
    </div>
  );
}
