import { match } from "ts-pattern";
import type { AccountOutcome } from "../protocol/client.ts";
import {
  emailRejection,
  passwordRejection,
  usernameRejection,
} from "./accountRules.ts";

export type AccountField =
  | "username"
  | "email"
  | "password"
  | "timeZone"
  | "invite";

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

export type FailedOutcome =
  | Exclude<AccountOutcome, { readonly kind: "accepted" }>
  | { readonly kind: "storageUnavailable" };

function inField(field: AccountField, message: string): AccountProblem {
  return { kind: "field", field, message };
}

function inForm(message: string): AccountProblem {
  return { kind: "form", message };
}

function problemOfRejection(rejection: string): AccountProblem {
  return match(rejection)
    .returnType<AccountProblem>()
    .with("usernameInvalid", () =>
      inField("username", "Use a–z, 0–9, dots, dashes and underscores."),
    )
    .with("usernameTaken", () => inField("username", "This username is taken."))
    .with("passwordTooShort", () =>
      inField("password", "Use at least 8 characters."),
    )
    .with("passwordTooLong", () =>
      inField("password", "Use at most 255 characters."),
    )
    .with("emailMalformed", () =>
      inField("email", "Enter a valid email address."),
    )
    .with("emailTooLong", () => inField("email", "Use at most 254 characters."))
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
    .otherwise(() => inForm("The server refused it."));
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
        : inForm("The server refused it."),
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
    .with({ kind: "unauthenticated" }, () =>
      inForm("Your session has expired."),
    )
    .with(
      { kind: "refused" },
      { kind: "unsendable" },
      { kind: "planGone" },
      { kind: "unexpectedReply" },
      () => inForm("Something went wrong. Try again."),
    )
    .exhaustive();
}

type FieldValues = Readonly<Partial<Record<AccountField, string>>>;

const MISSING: Readonly<Record<AccountField, string>> = {
  username: "Enter a username.",
  email: "Enter an email address.",
  password: "Enter a password.",
  timeZone: "Choose a time zone.",
  invite: "Enter your invite code.",
};

const FIELD_ORDER: readonly AccountField[] = [
  "username",
  "email",
  "password",
  "timeZone",
  "invite",
];

export function missingFields(values: FieldValues): readonly AccountProblem[] {
  return FIELD_ORDER.filter((field) => values[field] === "").map((field) =>
    inField(field, MISSING[field]),
  );
}

/** What the server would refuse, without asking it. */
export function invalidFields(values: FieldValues): readonly AccountProblem[] {
  const { username, email, password } = values;
  const rejections = [
    username === undefined || username === ""
      ? null
      : usernameRejection(username),
    email === undefined || email === "" ? null : emailRejection(email),
    password === undefined || password === ""
      ? null
      : passwordRejection(password),
  ];
  return [
    ...missingFields(values),
    ...rejections.flatMap((rejection) =>
      rejection === null ? [] : [problemOfRejection(rejection)],
    ),
  ];
}
