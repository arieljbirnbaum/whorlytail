import { readFileSync } from "node:fs";
import { z } from "zod";

const fixtureFileSchema = z.record(z.string(), z.array(z.unknown()));

type FixtureFile = "requests" | "responses" | "refused";

export function wireFixtures(file: FixtureFile): [string, unknown[]][] {
  const path = new URL(`../../../wire/fixtures/${file}.json`, import.meta.url);
  return Object.entries(
    fixtureFileSchema.parse(JSON.parse(readFileSync(path, "utf8"))),
  );
}

export function wireFixture(
  file: FixtureFile,
  schemaName: string,
  index: number,
): unknown {
  const examples = new Map(wireFixtures(file)).get(schemaName) ?? [];
  if (index >= examples.length) {
    throw new Error(`${file} has no ${schemaName} example ${String(index)}`);
  }
  return examples[index];
}
