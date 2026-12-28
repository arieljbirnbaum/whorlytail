import type { RejectionName } from "../protocol/schema.generated.ts";
import { ACCOUNT_RULES } from "./accountRules.generated.ts";

/** What the server would refuse about an account field, without asking it. */

function lengthOf(text: string): number {
  return [...text].length;
}

export function usernameRejection(username: string): RejectionName | null {
  return ACCOUNT_RULES.username.pattern.test(username)
    ? null
    : "usernameInvalid";
}

export function emailRejection(email: string): RejectionName | null {
  if (lengthOf(email) > ACCOUNT_RULES.email.maxLength) {
    return "emailTooLong";
  }
  return ACCOUNT_RULES.email.pattern.test(email) ? null : "emailMalformed";
}

export function passwordRejection(password: string): RejectionName | null {
  const { minLength, maxLength } = ACCOUNT_RULES.password;
  const length = lengthOf(password);
  if (length < minLength) {
    return "passwordTooShort";
  }
  return length > maxLength ? "passwordTooLong" : null;
}
