import { type ReactNode, useEffect, useRef } from "react";
import { Icon } from "../../Icon.tsx";
import { useSecondsUntil, waitLabel } from "../../useSecondsUntil.ts";
import type { AccountProblem } from "../accountProblem.ts";
import type { Submission } from "./useSubmission.ts";

function RateLimitMessage(props: {
  readonly retryAtMs: number;
  readonly onElapsed: () => void;
}) {
  const { onElapsed } = props;
  const seconds = useSecondsUntil(props.retryAtMs);
  useEffect(() => {
    if (seconds === 0) {
      onElapsed();
    }
  }, [seconds, onElapsed]);
  return (
    <div className="wt-form-problem">
      <span role="alert">Too many attempts.</span>{" "}
      <span role="timer">Try again in {waitLabel(seconds)}.</span>
    </div>
  );
}

export function FormProblem(props: { readonly submission: Submission }) {
  const { problems, refuse } = props.submission;
  const problem = problems.find(({ kind }) => kind !== "field");
  if (problem === undefined || problem.kind === "field") {
    return null;
  }
  return problem.kind === "rateLimited" ? (
    <RateLimitMessage
      key={problem.retryAtMs}
      retryAtMs={problem.retryAtMs}
      onElapsed={() => {
        refuse([]);
      }}
    />
  ) : (
    <p className="wt-form-problem" role="alert">
      {problem.message}
    </p>
  );
}

function isBlocked({ isRunning, problems }: Submission): boolean {
  return isRunning || problems.some(({ kind }) => kind === "rateLimited");
}

export function SubmitButton(props: {
  readonly submission: Submission;
  readonly label: string;
}) {
  const { submission } = props;
  return (
    <button
      type="submit"
      className="wt-button"
      data-kind="primary"
      aria-disabled={isBlocked(submission)}
      aria-busy={submission.isRunning}
    >
      {submission.isRunning ? (
        <span className="wt-sync-icon" data-spinning>
          <Icon name="sync" sizePx={14} />
        </span>
      ) : null}
      {props.label}
    </button>
  );
}

export function AccountForm(props: {
  readonly submission: Submission;
  readonly submitLabel: string;
  /** Problems found here keep the request from being sent. */
  readonly check: () => readonly AccountProblem[];
  readonly onSubmit: () => void;
  readonly isFocusedFirst: boolean;
  readonly children: ReactNode;
}) {
  const { submission, isFocusedFirst } = props;
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (isFocusedFirst) {
      form.current?.querySelector("input")?.focus();
    }
  }, [isFocusedFirst]);

  const { problems } = submission;
  useEffect(() => {
    if (problems.some(({ kind }) => kind === "field")) {
      form.current
        ?.querySelector<HTMLInputElement>('input[aria-invalid="true"]')
        ?.focus();
    }
  }, [problems]);

  return (
    <form
      ref={form}
      className="wt-form"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (isBlocked(submission)) {
          return;
        }
        const found = props.check();
        submission.refuse(found);
        if (found.length === 0) {
          props.onSubmit();
        }
      }}
    >
      {props.children}
      <FormProblem submission={submission} />
      <SubmitButton submission={submission} label={props.submitLabel} />
    </form>
  );
}
