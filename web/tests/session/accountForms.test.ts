import { describe, expect, test } from "vitest";
import {
  EMAIL_FORM,
  type FormReading,
  LOG_IN_FORM,
  NEW_PASSWORD_FORM,
  readForm,
  SIGN_UP_FORM,
} from "../../src/session/accountForms.ts";

const FILLED = {
  username: "ada",
  email: "ada@example.com",
  password: "correct horse",
  timeZone: "UTC",
  invite: "code",
};

function wrongFields(reading: FormReading<unknown>): readonly unknown[] {
  return reading.kind === "valid"
    ? []
    : reading.problems.map((problem) =>
        problem.kind === "field" ? problem.field : null,
      );
}

describe("a form", () => {
  test("names every empty field once, in order", () => {
    const empty = {
      username: " ",
      email: "",
      password: "",
      timeZone: "",
      invite: "",
    };
    expect(wrongFields(readForm(SIGN_UP_FORM, empty))).toEqual([
      "username",
      "email",
      "password",
      "timeZone",
      "invite",
    ]);
  });

  test("sends its text without the spaces around it, but passwords as typed", () => {
    const typed = {
      ...FILLED,
      username: " ada ",
      email: "ada@example.com ",
      password: " correct horse ",
      invite: "\tcode",
    };
    expect(readForm(SIGN_UP_FORM, typed)).toEqual({
      kind: "valid",
      values: { ...FILLED, password: " correct horse " },
    });
  });

  test("leaves the rules for old credentials to the server", () => {
    const old = { username: "Ada", password: "short" };
    expect(readForm(LOG_IN_FORM, old).kind).toBe("valid");
  });

  test("tells what the server would refuse", () => {
    expect(wrongFields(readForm(EMAIL_FORM, { email: "ada" }))).toEqual([
      "email",
    ]);
    expect(readForm(NEW_PASSWORD_FORM, { password: "1234567" })).toEqual({
      kind: "invalid",
      problems: [
        {
          kind: "field",
          field: "password",
          message: "Use at least 8 characters.",
        },
      ],
    });
  });
});
