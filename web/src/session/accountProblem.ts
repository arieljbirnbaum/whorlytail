import { match } from "ts-pattern";
import { z } from "zod";
import type { RejectionName } from "../protocol/schema.generated.ts";
import type { SessionOutcome } from "../sync/workspaceRepository.ts";
import { ACCOUNT_RULES } from "./accountRules.generated.ts";

export const accountField = z.enum([
  "username",
  "email",
  "password",
  "timeZone",
  "invite",
]);

export type AccountField = z.infer<typeof accountField>;

export type AccountProblem =
  | {
      readonly kind: "field";
      readonly field: AccountField;
      readonly message: string;
    }
  | { readonly kind: "form"; readonly message: string }
  /** A mailed link that no retry can make work. */
  | { readonly kind: "linkUnusable"; readonly message: string }
  /** Nothing is accepted before `retryAtMs`. */
  | { readonly kind: "rateLimited"; readonly retryAtMs: number };

export type FailedOutcome = Exclude<
  SessionOutcome,
  { readonly kind: "accepted" }
>;

function inField(field: AccountField, message: string): AccountProblem {
  return { kind: "field", field, message };
}

function inForm(message: string): AccountProblem {
  return { kind: "form", message };
}

const REFUSED = "The server refused it.";

const UNEXPECTED_PROBLEM = inForm("Something went wrong. Try again.");

/** A request that breaks unexpectedly is a problem too, so a form never waits forever. */
export async function settledProblem(
  request: () => Promise<AccountProblem | null>,
): Promise<AccountProblem | null> {
  try {
    return await request();
  } catch (error) {
    console.error("An account request failed unexpectedly", error);
    return UNEXPECTED_PROBLEM;
  }
}

function problemOfRejection(rejection: RejectionName): AccountProblem {
  const { email, password } = ACCOUNT_RULES;
  return match(rejection)
    .returnType<AccountProblem>()
    .with("usernameInvalid", () =>
      inField(
        "username",
        `Enter a username of up to ${ACCOUNT_RULES.username.maxLength} characters, without spaces at the beginning or end.`,
      ),
    )
    .with("usernameTaken", () => inField("username", "This username is taken."))
    .with("passwordTooShort", () =>
      inField("password", `Use at least ${password.minLength} characters.`),
    )
    .with("passwordTooLong", () =>
      inField("password", `Use at most ${password.maxLength} characters.`),
    )
    .with("emailMalformed", () =>
      inField("email", "Enter a valid email address."),
    )
    .with("emailTooLong", () =>
      inField("email", `Use at most ${email.maxLength} characters.`),
    )
    .with("emailAddressTaken", () =>
      inField("email", "Another account uses this address."),
    )
    .with("timeZoneInvalid", () =>
      inField("timeZone", "The server doesn't know this time zone."),
    )
    .with("inviteInvalid", () =>
      inField("invite", "This invite code is wrong or already used."),
    )
    .with("invalidCredentials", () => inForm("Wrong username or password."))
    .with("emailTokenInvalid", "resetTokenInvalid", () => ({
      kind: "linkUnusable",
      message: "This link has expired or was already used.",
    }))
    .with("currentPasswordWrong", "planIdTaken", "unknownPlan", () =>
      inForm(REFUSED),
    )
    .exhaustive();
}

export function rejectionMessage(rejection: RejectionName): string {
  const problem = problemOfRejection(rejection);
  return problem.kind === "rateLimited" ? REFUSED : problem.message;
}

export function problemOf(
  outcome: FailedOutcome,
  nowMs: number,
): AccountProblem {
  return match(outcome)
    .returnType<AccountProblem>()
    .with({ kind: "rejected" }, ({ rejection }) =>
      typeof rejection === "string"
        ? problemOfRejection(rejection)
        : inForm(REFUSED),
    )
    .with({ kind: "rateLimited" }, ({ retryAfterMs }) => ({
      kind: "rateLimited",
      retryAtMs: nowMs + retryAfterMs,
    }))
    .with({ kind: "unreachable" }, () =>
      inForm("Can't reach the server. Check your connection."),
    )
    .with({ kind: "serverError" }, () =>
      inForm("The server has a problem. Try again in a moment."),
    )
    .with({ kind: "misconfigured" }, () =>
      inForm("Server settings are missing."),
    )
    .with({ kind: "storageUnavailable" }, () =>
      inForm("This browser's storage is unavailable."),
    )
    .with({ kind: "otherAccountPresent" }, () =>
      inForm("Another account is logged in on this browser. Sign out first."),
    )
    .with({ kind: "unauthenticated" }, () =>
      inForm("Your session has expired."),
    )
    .with(
      { kind: "refused" },
      { kind: "unsendable" },
      { kind: "planGone" },
      { kind: "unexpectedReply" },
      () => UNEXPECTED_PROBLEM,
    )
    .exhaustive();
}
