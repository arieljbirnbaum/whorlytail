import { execFileSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { z } from "zod";
import * as generated from "../../src/protocol/schema.generated.ts";
import { wireFixtures } from "./fixtures.ts";

const codecs = new Map<string, z.ZodType>(
  Object.entries(generated).map(([name, schema]) => [name, schema]),
);

function codec(name: string): z.ZodType {
  const schema = codecs.get(name);
  if (schema === undefined) {
    throw new Error(`No codec for ${name}`);
  }
  return schema;
}

test("the generated codecs match the sealed schemas", () => {
  execFileSync("node", ["scripts/generate-protocol.mjs", "--check"], {
    stdio: "pipe",
  });
});

test("every sealed schema has a codec", () => {
  const names = readdirSync(new URL("../../../wire/schema", import.meta.url))
    .filter((file) => file.endsWith(".json"))
    .map((file) => file.slice(0, -".json".length));
  expect([...codecs.keys()]).toEqual(expect.arrayContaining(names));
});

describe.each<"requests" | "responses">(["requests", "responses"])(
  "%s.json",
  (file) => {
    test.each(wireFixtures(file))("%s round-trips", (name, examples) => {
      expect(examples.length).toBeGreaterThan(0);
      for (const example of examples) {
        expect(codec(name).parse(example)).toEqual(example);
      }
    });

    test.each(wireFixtures(file))("%s is closed", (name, examples) => {
      for (const example of examples) {
        const widened = { ...z.looseObject({}).parse(example), surprise: 1 };
        expect(codec(name).safeParse(widened).success).toBe(false);
      }
    });
  },
);

test.each(wireFixtures("refused"))(
  "%s refuses what the server refuses",
  (name, examples) => {
    expect(
      examples.filter((example) => codec(name).safeParse(example).success),
    ).toEqual([]);
  },
);

test("an instant without its Z is refused, though the server would read it", () => {
  expect(
    generated.DateTime.safeParse({
      fixed: { instant: "2026-12-27T09:00:00", timeZone: "Europe/Berlin" },
    }).success,
  ).toBe(false);
});

test("a nested composite is closed too", () => {
  expect(
    generated.BacklogCommand.safeParse({
      command: "addDependencyEdge",
      edge: { blocker: "a", blocked: "b", weight: 1 },
    }).success,
  ).toBe(false);
  expect(
    generated.BacklogCommand.safeParse({
      command: "addDependencyEdge",
      blocker: "a",
      blocked: "b",
    }).success,
  ).toBe(false);
});
