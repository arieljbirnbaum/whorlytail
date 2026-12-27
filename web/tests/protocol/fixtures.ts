import { readFileSync } from "node:fs";
import { z } from "zod";

const fixtureFileSchema = z.record(z.string(), z.array(z.unknown()));

export function wireFixtures(
  file: "requests" | "responses",
): [string, unknown[]][] {
  const path = new URL(`../../../wire/fixtures/${file}.json`, import.meta.url);
  return Object.entries(
    fixtureFileSchema.parse(JSON.parse(readFileSync(path, "utf8"))),
  );
}

export function wireFixture(
  file: "requests" | "responses",
  schemaName: string,
  index: number,
): unknown {
  const examples = new Map(wireFixtures(file)).get(schemaName) ?? [];
  if (index >= examples.length) {
    throw new Error(`${file} has no ${schemaName} example ${String(index)}`);
  }
  return examples[index];
}
