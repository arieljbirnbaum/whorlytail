import { createHash } from "node:crypto";
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import { planUri } from "../../src/domain/starterPlan.ts";
import {
  loadPasswordChecks,
  type PasswordChecks,
} from "../../src/session/passwordStrength.ts";

const hash = (password: string): string =>
  createHash("sha1").update(password).digest("hex").toUpperCase();

let checks: PasswordChecks;

beforeAll(async () => {
  checks = await loadPasswordChecks();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("breached passwords", () => {
  test("sends only the first five characters of the hash", async () => {
    const digest = hash("gatoconbotas");
    const requests: string[] = [];
    vi.stubGlobal("fetch", async (input: string) => {
      requests.push(input);
      return new Response(
        `00000000000000000000000000000000000:1\r\n${digest.slice(5)}:42\r\n`,
      );
    });
    expect(await checks.isExposed("gatoconbotas")).toBe(true);
    expect(requests).toEqual([
      `https://api.pwnedpasswords.com/range/${digest.slice(0, 5)}`,
    ]);
  });

  test("ignores padding entries and passwords that are not listed", async () => {
    const digest = hash("correct horse 9");
    vi.stubGlobal(
      "fetch",
      async () => new Response(`${digest.slice(5)}:0\r\n`),
    );
    expect(await checks.isExposed("correct horse 9")).toBe(false);
    vi.stubGlobal("fetch", async () => new Response(""));
    expect(await checks.isExposed("correct horse 9")).toBe(false);
  });

  test.each(["offline", "server error"])(
    "keeps the local estimate when the check fails: %s",
    async (failure) => {
      vi.stubGlobal("fetch", async () => {
        if (failure === "offline") {
          throw new TypeError("Failed to fetch");
        }
        return new Response("", { status: 503 });
      });
      expect(await checks.isExposed("Correct-Horse-Battery-9")).toBe(false);
      expect(checks.estimate("Correct-Horse-Battery-9", []).label).toBe(
        "Very strong",
      );
    },
  );
});

test("plan addresses encode the username", () => {
  expect(planUri("ada.l-1_x", "whorlytail.test", "1")).toBe(
    "whorlytail://ada.l-1_x@whorlytail.test/plan/1",
  );
  expect(planUri("Zoë @/%!'()*~", "whorlytail.test", "1")).toBe(
    "whorlytail://Zo%C3%AB%20%40%2F%25%21%27%28%29%2A~@whorlytail.test/plan/1",
  );
});
