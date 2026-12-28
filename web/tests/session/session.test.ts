import { describe, expect, test } from "vitest";
import {
  accountLinkOf,
  hasAccountLinkParameters,
  linkSearch,
} from "../../src/session/accountLink.ts";
import { loadPasswordChecks } from "../../src/session/passwordStrength.ts";
import {
  availableTimeZones,
  matchingTimeZones,
  timeZoneLabel,
} from "../../src/session/timeZones.ts";

describe("mailed links", () => {
  test.each([
    ["?verify=abc", { kind: "verifyEmail", token: "abc" }],
    ["?reset=x-_1", { kind: "passwordReset", token: "x-_1" }],
    ["?api=live&reset=abc", { kind: "passwordReset", token: "abc" }],
    ["?verify=abc&reset=abc", null],
    ["?verify=", null],
    ["?api=live", null],
    ["", null],
  ])("%o", (search, link) => {
    expect(accountLinkOf(search)).toEqual(link);
  });

  test.each([
    ["?verify=abc", true],
    ["?api=live&reset=abc", true],
    ["?verify=", true],
    ["?verify=abc&reset=abc", true],
    ["?api=live", false],
    ["", false],
  ])("detects link parameters in %o", (search, expected) => {
    expect(hasAccountLinkParameters(search)).toBe(expected);
  });

  test("leave the rest of the query alone", () => {
    expect(linkSearch("?api=live&verify=abc", null)).toBe("?api=live");
    expect(linkSearch("?verify=abc", null)).toBe("");
    expect(
      linkSearch("?api=live&verify=abc", { kind: "passwordReset", token: "x" }),
    ).toBe("?api=live&reset=x");
  });
});

test.each([
  ["12345678", "Weak"],
  ["Password1!", "Weak"],
  ["ada@example.com", "Weak"],
  ["Sunflower-42", "Fair"],
  ["blue sunflower", "Strong"],
  ["Correct-Horse-Battery-9", "Very strong"],
])("the strength of %o is %o", async (password, label) => {
  const { estimate } = await loadPasswordChecks();
  expect(estimate(password, ["ada", "ada@example.com"]).label).toBe(label);
});

describe("time zones", () => {
  const WINTER = Date.UTC(2026, 11, 28);
  const SUMMER = Date.UTC(2026, 6, 15);

  test.each([
    ["Europe/Berlin", WINTER, "Europe/Berlin (UTC+1)"],
    ["Europe/Berlin", SUMMER, "Europe/Berlin (UTC+2)"],
    ["Asia/Kolkata", WINTER, "Asia/Kolkata (UTC+5:30)"],
    ["America/New_York", WINTER, "America/New_York (UTC−5)"],
    ["UTC", WINTER, "UTC (UTC)"],
  ])("%s at %d", (timeZone, nowMs, label) => {
    expect(timeZoneLabel(timeZone, nowMs)).toBe(label);
  });

  test("are found by any words of their name", () => {
    const zones = availableTimeZones("Europe/Berlin");
    expect(matchingTimeZones(zones, "new york")).toEqual(["America/New_York"]);
    expect(matchingTimeZones(zones, "BERLIN eur")).toEqual(["Europe/Berlin"]);
    expect(matchingTimeZones(zones, "")).toEqual(zones);
    expect(matchingTimeZones(zones, "atlantis")).toEqual([]);
  });

  test("always include the browser's own", () => {
    expect(availableTimeZones("Etc/GMT+3")).toContain("Etc/GMT+3");
  });
});
