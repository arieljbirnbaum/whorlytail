import { useCallback, useState } from "react";
import {
  type AccountField,
  type AccountProblem,
  type FailedOutcome,
  problemOf,
} from "../accountProblem.ts";

type Outcome = { readonly kind: "accepted" } | FailedOutcome;

export type Submission = {
  readonly isRunning: boolean;
  readonly problems: readonly AccountProblem[];
  readonly run: (
    request: () => Promise<Outcome>,
    onAccepted: () => void,
  ) => void;
  readonly refuse: (problems: readonly AccountProblem[]) => void;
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
    void request().then((outcome) => {
      setIsRunning(false);
      if (outcome.kind === "accepted") {
        setProblems([]);
        onAccepted();
      } else {
        setProblems([problemOf(outcome, Date.now())]);
      }
    });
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
  return { isRunning, problems, run, refuse: setProblems, forget };
}
