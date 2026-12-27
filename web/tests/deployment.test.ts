import { describe, expect, test } from "vitest";
import { deploymentOf } from "../src/deployment.ts";

describe("a pull request preview", () => {
  test.each(["", "?debug=sync", "?api=", "?api=other"])(
    "answers from sample data with %j",
    (search) => {
      expect(deploymentOf("/r/pr-7/app/", search, true)).toEqual({
        name: "whorlytail:/r/pr-7/app/",
        server: "simulated",
      });
    },
  );

  test("uses its API and separate storage with ?api=live", () => {
    expect(deploymentOf("/r/pr-7/app/", "?debug=sync&api=live", true)).toEqual({
      name: "whorlytail:/r/pr-7/app/:live",
      server: "configured",
    });
  });
});

test("any other build ignores ?api", () => {
  expect(deploymentOf("/app/", "?api=live", false)).toEqual({
    name: "whorlytail:/app/",
    server: "configured",
  });
});
