import { describe, expect, test, vi } from "vitest";
import type { RejectionName } from "../../src/protocol/schema.generated.ts";
import {
  type FailedOutcome,
  problemOf,
  settledProblem,
} from "../../src/session/accountProblem.ts";

const NOW = Date.UTC(2026, 6, 15, 10);

function rejected(rejection: RejectionName): FailedOutcome {
  return { kind: "rejected", rejection };
}

describe("a refused request", () => {
  test.each<[RejectionName, string]>([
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

  test.each<RejectionName>(["emailTokenInvalid", "resetTokenInvalid"])(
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

test("a request that throws ends as a problem instead of running forever", async () => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
  expect(
    await settledProblem(() => Promise.reject(new Error("broken"))),
  ).toEqual({ kind: "form", message: "Something went wrong. Try again." });
  expect(logged).toHaveBeenCalledOnce();
  expect(await settledProblem(() => Promise.resolve(null))).toBeNull();
  logged.mockRestore();
});
