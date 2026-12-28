import { z } from "zod";
import type { RejectionName } from "../protocol/schema.generated.ts";
import {
  type AccountProblem,
  accountField,
  rejectionMessage,
} from "./accountProblem.ts";
import {
  emailRejection,
  passwordRejection,
  usernameRejection,
} from "./accountRules.ts";

/** What each form sends, and what it can tell is wrong before it sends it. */

const text = z.string();
const trimmed = z.string().trim();

function filled(input: z.ZodType<string, string>, missing: string) {
  return input.refine((value) => value !== "", missing);
}

function accepted(
  input: z.ZodType<string, string>,
  missing: string,
  rejectionOf: (value: string) => RejectionName | null,
) {
  return input.superRefine((value, context) => {
    const rejection = value === "" ? null : rejectionOf(value);
    if (value === "") {
      context.addIssue(missing);
    } else if (rejection !== null) {
      context.addIssue(rejectionMessage(rejection));
    }
  });
}

const knownUsername = filled(trimmed, "Enter a username.");
const knownPassword = filled(text, "Enter a password.");
const newPassword = accepted(text, "Enter a password.", passwordRejection);
const newEmail = accepted(trimmed, "Enter an email address.", emailRejection);

export const LOG_IN_FORM = z.strictObject({
  username: knownUsername,
  password: knownPassword,
});

export const SIGN_UP_FORM = z.strictObject({
  username: accepted(trimmed, "Enter a username.", usernameRejection),
  email: newEmail,
  password: newPassword,
  timeZone: filled(text, "Choose a time zone."),
  invite: filled(trimmed, "Enter your invite code."),
});

export const RESET_REQUEST_FORM = z.strictObject({ username: knownUsername });

export const NEW_PASSWORD_FORM = z.strictObject({ password: newPassword });

export const EMAIL_FORM = z.strictObject({ email: newEmail });

export type FormReading<Values> =
  | { readonly kind: "valid"; readonly values: Values }
  | { readonly kind: "invalid"; readonly problems: readonly AccountProblem[] };

export function readForm<Values, Input>(
  form: z.ZodType<Values, Input>,
  input: Input,
): FormReading<Values> {
  const read = form.safeParse(input);
  return read.success
    ? { kind: "valid", values: read.data }
    : {
        kind: "invalid",
        problems: read.error.issues.map(({ path, message }) => ({
          kind: "field",
          field: accountField.parse(path[0]),
          message,
        })),
      };
}
