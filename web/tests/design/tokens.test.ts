import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

function readDesignFile(name: string): string {
  return readFileSync(
    new URL(`../../../design/src/${name}`, import.meta.url),
    "utf8",
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function record(value: unknown, key: string): Record<string, unknown> {
  const child = isRecord(value) ? value[key] : undefined;
  if (!isRecord(child)) {
    throw new Error(`tokens.json has no ${key}`);
  }
  return child;
}

function cssVariables(theme: string): Map<string, string> {
  const css = readDesignFile("tokens.css");
  const start = css.indexOf(`[data-theme="${theme}"] {`);
  const block = css.slice(start, css.indexOf("\n}", start));
  return new Map(
    [...block.matchAll(/--wt-([a-z0-9-]+): ([^;]+);/g)].map((match) => [
      match[1] ?? "",
      match[2] ?? "",
    ]),
  );
}

const themes = record(JSON.parse(readDesignFile("tokens.json")), "themes");

describe.each(Object.keys(themes))("%s theme tokens", (theme) => {
  it("agree between tokens.json and tokens.css", () => {
    const variables = cssVariables(theme);
    for (const [name, value] of Object.entries(record(themes, theme))) {
      if (name === "label") {
        continue;
      }
      const variable = name.replace(
        /[A-Z]/g,
        (letter) => `-${letter.toLowerCase()}`,
      );
      expect([variable, variables.get(variable)]).toEqual([variable, value]);
    }
  });

  it("matches tick pills to the gutter", () => {
    const variables = cssVariables(theme);
    expect(variables.get("tick-pill-surface")).toBe(
      variables.get("calendar-gutter"),
    );
  });
});
