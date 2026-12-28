import { describe, expect, test } from "vitest";
import {
  type FailedOutcome,
  invalidFields,
  missingFields,
  problemOf,
} from "../../src/session/accountProblem.ts";

const NOW = Date.UTC(2026, 6, 15, 10);

function rejected(rejection: string): FailedOutcome {
  return { kind: "rejected", rejection };
}

describe("a refused request", () => {
  test.each([
    ["usernameInvalid", "username"],
    ["usernameTaken", "username"],
    ["emailMalformed", "email"],
    ["emailTooLong", "email"],
    ["emailAddressTaken", "email"],
    ["passwordTooShort", "password"],
    ["passwordTooLong", "password"],
    ["timeZoneInvalid", "timeZone"],
    ["inviteInvalid", "invite"],
  ])("%s belongs to the field %s", (rejection, field) => {
    expect(problemOf(rejected(rejection), NOW)).toMatchObject({
      kind: "field",
      field,
    });
  });

  test("wrong credentials don't tell which part is wrong", () => {
    expect(problemOf(rejected("invalidCredentials"), NOW)).toEqual({
      kind: "form",
      message: "Wrong username or password.",
    });
  });

  test.each(["emailTokenInvalid", "resetTokenInvalid"])(
    "%s can't be tried again",
    (rejection) => {
      expect(problemOf(rejected(rejection), NOW).kind).toBe("linkUnusable");
    },
  );

  test("a rate limit says when it ends", () => {
    const outcome: FailedOutcome = { kind: "rateLimited", retryAfterMs: 9_000 };
    expect(problemOf(outcome, NOW)).toEqual({
      kind: "rateLimited",
      retryAtMs: NOW + 9_000,
    });
  });

  test("a lost connection and a broken server read differently", () => {
    const unreachable = problemOf({ kind: "unreachable" }, NOW);
    const broken = problemOf({ kind: "serverError", retryAfterMs: null }, NOW);
    expect(unreachable).toMatchObject({
      message: "Can't reach the server. Check your connection.",
    });
    expect(broken).toMatchObject({
      message: "The server has a problem. Try again in a moment.",
    });
  });
});

describe("checks before a request", () => {
  function fieldsOf(problems: ReturnType<typeof invalidFields>) {
    return problems.map((problem) =>
      problem.kind === "field" ? problem.field : null,
    );
  }

  test("name every empty field once", () => {
    const values = { username: "", email: "", password: "", invite: "" };
    expect(fieldsOf(invalidFields(values))).toEqual([
      "username",
      "email",
      "password",
      "invite",
    ]);
  });

  test("leave a short password to the server when logging in", () => {
    expect(missingFields({ username: "ada", password: "short" })).toEqual([]);
  });

  test.each([
    [{ username: "Ada" }, ["username"]],
    [{ username: "ada lovelace" }, ["username"]],
    [{ username: "ada.l-1_x" }, []],
    [{ email: "ada@localhost" }, ["email"]],
    [{ email: "ada@@example.com" }, ["email"]],
    [{ email: "ada@example.com" }, []],
    [{ email: `${"a".repeat(250)}@b.c` }, []],
    [{ email: `${"a".repeat(251)}@b.c` }, ["email"]],
    [{ password: "1234567" }, ["password"]],
    [{ password: "🐼🐼🐼🐼" }, ["password"]],
    [{ password: "12345678" }, []],
    [{ password: "x".repeat(256) }, ["password"]],
  ])("%o", (values, fields) => {
    expect(fieldsOf(invalidFields(values))).toEqual(fields);
  });
});
