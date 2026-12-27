#!/usr/bin/env node
/**
 * Writes src/protocol/schema.generated.ts from the sealed JSON Schemas in
 * wire/schema. Pass --check to fail on drift instead of writing.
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
const outputPath = path.join(webRoot, "src/protocol/schema.generated.ts");

/**
 * The export leaves these positions empty because Haskell parses them by hand.
 * Any other empty schema fails the run, so a new opaque field needs a decision.
 */
const OPAQUE_POSITIONS = new Map([
  ["DateTime", "dateTimeSchema"],
  ["CycleInterval.endTime", "DateTime"],
  ["CycleInterval.startTime", "DateTime"],
  ["DueRow.due", "DateTime"],
  ["BacklogCommand.setDue.due", "DateTime"],
  ["VersionedRead.SnapshotRead.result", "z.unknown()"],
  ["BacklogCommand.bulk.commands[]", "BacklogStep"],
]);

/** The server refuses a bulk inside a bulk, so bulk entries are typed apart. */
const RECURSIVE_COMMAND = {
  schema: "BacklogCommand",
  member: "bulk",
  stepName: "BacklogStep",
};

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
  if (print !== "{}" && !namesByFingerprint.has(print)) {
    namesByFingerprint.set(print, name);
  }
}

const emitted = new Set();
const declarations = [];

function lastCommentLine(schema) {
  const lines = String(schema.$comment ?? "").split("\n");
  return lines[lines.length - 1];
}

function memberLabel(member, index) {
  const discriminator = member.properties?.command?.const;
  if (typeof discriminator === "string") {
    return discriminator;
  }
  const comment = lastCommentLine(member);
  return comment.length > 0 ? comment : String(index);
}

function distinctMembers(members) {
  const seen = new Set();
  return members.filter((member) => {
    const print = fingerprint(member);
    if (seen.has(print)) {
      return false;
    }
    seen.add(print);
    return true;
  });
}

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
  const distinct = distinctMembers(members);
  if (distinct.every((member) => typeof member.const === "string")) {
    return `z.enum(${JSON.stringify(distinct.map((member) => member.const))})`;
  }
  const sources = distinct.map((member, index) =>
    expression(member, `${position}.${memberLabel(member, index)}`),
  );
  const commands = distinct.every(
    (member) => typeof member.properties?.command?.const === "string",
  );
  return commands
    ? `z.discriminatedUnion("command", [${sources.join(", ")}])`
    : `z.union([${sources.join(", ")}])`;
}

function expression(schema, position) {
  const print = fingerprint(schema);
  if (print === "{}") {
    const opaque = OPAQUE_POSITIONS.get(position);
    if (opaque === undefined) {
      throw new Error(`${position} has an empty schema and no override`);
    }
    return schemas.has(opaque) ? reference(opaque) : opaque;
  }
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
      return "z.string()";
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

function pushDeclaration(name, source) {
  declarations.push(
    `export const ${name} = ${source};\nexport type ${name} = z.infer<typeof ${name}>;`,
  );
}

function declare(name) {
  if (emitted.has(name)) {
    return;
  }
  emitted.add(name);
  const schema = schemas.get(name);
  if (name === RECURSIVE_COMMAND.schema) {
    const steps = schema.oneOf.filter(
      (member) => member.properties.command.const !== RECURSIVE_COMMAND.member,
    );
    const bulk = schema.oneOf.filter(
      (member) => member.properties.command.const === RECURSIVE_COMMAND.member,
    );
    pushDeclaration(RECURSIVE_COMMAND.stepName, unionSource(steps, name));
    pushDeclaration(
      name,
      `z.discriminatedUnion("command", [...${RECURSIVE_COMMAND.stepName}.options, ${bulk
        .map((member) =>
          expression(member, `${name}.${RECURSIVE_COMMAND.member}`),
        )
        .join(", ")}])`,
    );
    return;
  }
  pushDeclaration(name, expression(schema, name));
}

for (const name of schemas.keys()) {
  declare(name);
}

const draft = `// Generated from wire/schema by scripts/generate-protocol.mjs. Do not edit.
import { z } from "zod";
import { dateTimeSchema } from "./dateTime.ts";

${declarations.join("\n\n")}
`;

const formatted = execFileSync(
  path.join(webRoot, "node_modules/.bin/biome"),
  ["format", `--stdin-file-path=${outputPath}`],
  { cwd: webRoot, input: draft, encoding: "utf8" },
);

if (process.argv.includes("--check")) {
  if (readFileSync(outputPath, "utf8") !== formatted) {
    console.error(
      "src/protocol/schema.generated.ts is stale; run npm run protocol",
    );
    process.exit(1);
  }
} else {
  writeFileSync(outputPath, formatted);
}
