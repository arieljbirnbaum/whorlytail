import { useCallback, useState } from "react";
import type { z } from "zod";
import { readForm } from "../accountForms.ts";
import {
  type AccountField,
  type AccountProblem,
  settledProblem,
} from "../accountProblem.ts";

export type Submission = {
  readonly isRunning: boolean;
  readonly problems: readonly AccountProblem[];
  /** The request answers with what went wrong, or null. */
  readonly run: (
    request: () => Promise<AccountProblem | null>,
    onAccepted: () => void,
  ) => void;
  /** Runs the request only with values that the form accepts. */
  readonly submit: <Values, Input>(
    form: z.ZodType<Values, Input>,
    input: Input,
    request: (values: Values) => Promise<AccountProblem | null>,
    onAccepted: () => void,
  ) => void;
  readonly clear: () => void;
  /** An edited field is no longer the one that was refused. */
  readonly forget: (field: AccountField) => void;
};

export function useSubmission(
  initialProblems: readonly AccountProblem[],
): Submission {
  const [isRunning, setIsRunning] = useState(false);
  const [problems, setProblems] = useState(initialProblems);
  const run = useCallback<Submission["run"]>((request, onAccepted) => {
    setIsRunning(true);
    setProblems([]);
    void settledProblem(request).then((problem) => {
      setIsRunning(false);
      if (problem === null) {
        onAccepted();
      } else {
        setProblems([problem]);
      }
    });
  }, []);
  const submit = useCallback<Submission["submit"]>(
    (form, input, request, onAccepted) => {
      const reading = readForm(form, input);
      if (reading.kind === "invalid") {
        setProblems(reading.problems);
      } else {
        run(() => request(reading.values), onAccepted);
      }
    },
    [run],
  );
  const clear = useCallback(() => {
    setProblems([]);
  }, []);
  const forget = useCallback((field: AccountField) => {
    setProblems((current) =>
      current.filter(
        (problem) =>
          problem.kind === "rateLimited" ||
          (problem.kind === "field" && problem.field !== field),
      ),
    );
  }, []);
  return { isRunning, problems, run, submit, clear, forget };
}
