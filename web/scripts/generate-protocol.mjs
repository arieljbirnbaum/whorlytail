#!/usr/bin/env node
/**
 * Writes src/protocol/schema.generated.ts from the sealed JSON Schemas in
 * wire/schema, and src/session/accountRules.generated.ts from
 * wire/account-rules.json. Pass --check to fail on drift instead of writing.
 */
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const webRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const schemaDir = path.resolve(webRoot, "../wire/schema");
const accountRulesPath = path.resolve(webRoot, "../wire/account-rules.json");

function withoutComments(value) {
  if (Array.isArray(value)) {
    return value.map(withoutComments);
  }
  if (value === null || typeof value !== "object") {
    return value;
  }
  return Object.fromEntries(
    Object.keys(value)
      .filter((key) => key !== "$comment")
      .sort()
      .map((key) => [
        key,
        key === "required"
          ? [...value[key]].sort()
          : withoutComments(value[key]),
      ]),
  );
}

function fingerprint(schema) {
  return JSON.stringify(withoutComments(schema));
}

function loadSchemas() {
  const schemas = new Map();
  for (const file of readdirSync(schemaDir).sort()) {
    if (file.endsWith(".json")) {
      schemas.set(
        file.slice(0, -".json".length),
        JSON.parse(readFileSync(path.join(schemaDir, file), "utf8")),
      );
    }
  }
  return schemas;
}

const schemas = loadSchemas();
const namesByFingerprint = new Map();
for (const [name, schema] of schemas) {
  const print = fingerprint(schema);
  if (!namesByFingerprint.has(print)) {
    namesByFingerprint.set(print, name);
  }
}

const emitted = new Set();
const declarations = [];

function reference(name) {
  declare(name);
  return name;
}

function objectSource(schema, position) {
  if (schema.additionalProperties !== false) {
    throw new Error(`${position} is an open object`);
  }
  const required = new Set(schema.required ?? []);
  const fields = Object.entries(schema.properties).map(([key, property]) => {
    const source = expression(property, `${position}.${key}`);
    return `${key}: ${required.has(key) ? source : `${source}.optional()`}`;
  });
  return `z.strictObject({ ${fields.join(", ")} })`;
}

function unionSource(members, position) {
  if (members.every((member) => typeof member.const === "string")) {
    return `z.enum(${JSON.stringify(members.map((member) => member.const))})`;
  }
  const sources = members.map((member, index) =>
    expression(member, `${position}|${String(index)}`),
  );
  const commands = members.every(
    (member) => typeof member.properties?.command?.const === "string",
  );
  return commands
    ? `z.discriminatedUnion("command", [${sources.join(", ")}])`
    : `z.union([${sources.join(", ")}])`;
}

function expression(schema, position) {
  const print = fingerprint(schema);
  const named = namesByFingerprint.get(print);
  if (named !== undefined && named !== position) {
    return reference(named);
  }
  if (Object.hasOwn(schema, "const")) {
    return `z.literal(${JSON.stringify(schema.const)})`;
  }
  const members = schema.oneOf ?? schema.anyOf;
  if (members !== undefined) {
    return unionSource(members, position);
  }
  switch (schema.type) {
    case "object":
      return objectSource(schema, position);
    case "array":
      return `z.array(${expression(schema.items, `${position}[]`)})`;
    case "string":
      return schema.pattern === undefined
        ? "z.string()"
        : `z.string().regex(${String(new RegExp(schema.pattern))})`;
    case "boolean":
      return "z.boolean()";
    case "integer":
      return "z.int()";
    case "null":
      return "z.null()";
    default:
      throw new Error(`${position} has an unsupported schema: ${print}`);
  }
}

function declare(name) {
  if (emitted.has(name)) {
    return;
  }
  emitted.add(name);
  const source = expression(schemas.get(name), name);
  declarations.push(
    `export const ${name} = ${source};\nexport type ${name} = z.infer<typeof ${name}>;`,
  );
}

for (const name of schemas.keys()) {
  declare(name);
}

const protocolSource = `// Generated from wire/schema by scripts/generate-protocol.mjs. Do not edit.
import { z } from "zod";

${declarations.join("\n\n")}
`;

function literal(value) {
  if (typeof value === "number") {
    return String(value);
  }
  const fields = Object.entries(value).map(([key, field]) =>
    key === "pattern"
      ? `${key}: ${String(new RegExp(field, "u"))}`
      : `${key}: ${literal(field)}`,
  );
  return `{ ${fields.join(", ")} }`;
}

const accountRulesSource = `// Generated from wire/account-rules.json by scripts/generate-protocol.mjs. Do not edit.

export const ACCOUNT_RULES = ${literal(JSON.parse(readFileSync(accountRulesPath, "utf8")))};
`;

function writeOrCheck(file, source) {
  const outputPath = path.join(webRoot, file);
  const formatted = execFileSync(
    path.join(webRoot, "node_modules/.bin/biome"),
    ["format", `--stdin-file-path=${outputPath}`],
    { cwd: webRoot, input: source, encoding: "utf8" },
  );
  if (!process.argv.includes("--check")) {
    writeFileSync(outputPath, formatted);
  } else if (readFileSync(outputPath, "utf8") !== formatted) {
    console.error(`${file} is stale; run npm run protocol`);
    process.exitCode = 1;
  }
}

writeOrCheck("src/protocol/schema.generated.ts", protocolSource);
writeOrCheck("src/session/accountRules.generated.ts", accountRulesSource);
