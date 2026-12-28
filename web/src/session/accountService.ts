import type {
  Credentials,
  PasswordReset,
  ProtocolClient,
  Registration,
} from "../protocol/client.ts";
import type {
  SessionOutcome,
  WorkspaceRepository,
} from "../sync/workspaceRepository.ts";
import { type AccountProblem, problemOf } from "./accountProblem.ts";

export type EmailVerification = {
  /** The account it is for. No other account may see the address. */
  readonly username: string;
  readonly email: string;
  readonly isSent: boolean;
  readonly problem: AccountProblem | null;
};

export type SignUpResult =
  | { readonly kind: "failed"; readonly problem: AccountProblem }
  /** The account exists whether or not its address could be mailed. */
  | {
      readonly kind: "signedUp";
      readonly verification: EmailVerification;
    };

export type SignOutResult =
  | { readonly kind: "signedOut" }
  | { readonly kind: "failed"; readonly problem: AccountProblem }
  /** There are more unsent edits than the user agreed to lose. */
  | { readonly kind: "unsentEdits" };

/** Null when the server accepted. */
type Problem = Promise<AccountProblem | null>;

/** Every request about the account itself, for all screens. */
export type AccountService = {
  readonly logIn: (credentials: Credentials) => Problem;
  readonly signUp: (
    registration: Registration,
    email: string,
  ) => Promise<SignUpResult>;
  readonly signOut: (discardableEditCount: number) => Promise<SignOutResult>;
  readonly requestEmailChange: (username: string, email: string) => Problem;
  readonly verifyEmail: (token: string) => Problem;
  readonly requestPasswordReset: (username: string) => Problem;
  readonly completePasswordReset: (reset: PasswordReset) => Problem;
};

export type AccountServiceDependencies = {
  readonly client: ProtocolClient;
  readonly repository: WorkspaceRepository;
  readonly now: () => number;
};

export function createAccountService({
  client,
  repository,
  now,
}: AccountServiceDependencies): AccountService {
  const problemIn = (outcome: SessionOutcome): AccountProblem | null =>
    outcome.kind === "accepted" ? null : problemOf(outcome, now());

  const requestEmailChange = async (username: string, email: string) =>
    problemIn(
      await repository.asAccount(username, () =>
        client.requestEmailChange(email),
      ),
    );

  return {
    logIn: async (credentials) =>
      problemIn(
        await repository.openSession(credentials.username, () =>
          client.logIn(credentials),
        ),
      ),
    signUp: async (registration, email) => {
      const { username } = registration;
      const refused = problemIn(
        await repository.openSession(username, () =>
          client.signUp(registration),
        ),
      );
      if (refused !== null) {
        return { kind: "failed", problem: refused };
      }
      const problem = await requestEmailChange(username, email);
      return {
        kind: "signedUp",
        verification: { username, email, isSent: problem === null, problem },
      };
    },
    signOut: async (discardableEditCount) => {
      const outcome = await repository.closeSession(discardableEditCount, () =>
        client.logOut(),
      );
      if (outcome.kind === "unsentEdits") {
        return outcome;
      }
      const problem = problemIn(outcome);
      return problem === null
        ? { kind: "signedOut" }
        : { kind: "failed", problem };
    },
    requestEmailChange,
    verifyEmail: async (token) => problemIn(await client.verifyEmail(token)),
    requestPasswordReset: async (username) =>
      problemIn(await client.requestPasswordReset(username)),
    completePasswordReset: async (reset) =>
      problemIn(await client.completePasswordReset(reset)),
  };
}
