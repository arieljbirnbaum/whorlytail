/** The server's rules for account fields, under the server's rejection names. */

const USERNAME = /^[a-z0-9._-]{1,64}$/;
const EMAIL =
  /^[\x21-\x3f\x41-\x7e]+@[\x21-\x3f\x41-\x7e]*\.[\x21-\x3f\x41-\x7e]*$/;
const EMAIL_MAX_LENGTH = 254;
const PASSWORD_MIN_LENGTH = 8;
const PASSWORD_MAX_LENGTH = 255;

export function usernameRejection(username: string): "usernameInvalid" | null {
  return USERNAME.test(username) ? null : "usernameInvalid";
}

export function emailRejection(
  email: string,
): "emailTooLong" | "emailMalformed" | null {
  if (email.length > EMAIL_MAX_LENGTH) {
    return "emailTooLong";
  }
  return EMAIL.test(email) ? null : "emailMalformed";
}

export function passwordRejection(
  password: string,
): "passwordTooShort" | "passwordTooLong" | null {
  const length = [...password].length;
  if (length < PASSWORD_MIN_LENGTH) {
    return "passwordTooShort";
  }
  return length > PASSWORD_MAX_LENGTH ? "passwordTooLong" : null;
}
