#!/usr/bin/env node
/**
 * Validates wire fixtures, web protocol request builders, and stub samples
 * against the sealed JSON Schemas under wire/schema. Drift fails the process.
 */
import { access, readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import { stubFaultSamples } from "../harness/web/stub-wire-samples.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const schemaDir = path.join(here, "schema");
const fixturesDir = path.join(here, "fixtures");
const webProtocolDir = path.join(root, "web", "src", "protocol");

const require = createRequire(import.meta.url);
const Ajv2020 = require("ajv/dist/2020.js").default;
const addFormats = require("ajv-formats");

const ajv = new Ajv2020({
  allErrors: true,
  strict: false,
  validateFormats: true,
});
addFormats(ajv);

async function loadSchemas() {
  const files = (await readdir(schemaDir)).filter((name) =>
    name.endsWith(".json"),
  );
  for (const file of files) {
    const name = file.slice(0, -".json".length);
    const schema = JSON.parse(
      await readFile(path.join(schemaDir, file), "utf8"),
    );
    ajv.addSchema(schema, name);
  }
}

function validate(name, value, label) {
  const validateFn = ajv.getSchema(name);
  if (validateFn === undefined) {
    throw new Error(`missing schema ${name} for ${label}`);
  }
  if (!validateFn(value)) {
    const detail = ajv.errorsText(validateFn.errors, { separator: "; " });
    throw new Error(`${label} failed ${name}: ${detail}`);
  }
}

async function validateFixtureFile(fileName) {
  const payload = JSON.parse(
    await readFile(path.join(fixturesDir, fileName), "utf8"),
  );
  let count = 0;
  for (const [schemaName, examples] of Object.entries(payload)) {
    if (!Array.isArray(examples)) {
      throw new Error(`${fileName}: ${schemaName} must be an array`);
    }
    for (const [index, example] of examples.entries()) {
      validate(schemaName, example, `${fileName}:${schemaName}[${index}]`);
      count += 1;
    }
  }
  return count;
}

/** Every sample in `refused.json` breaks its schema. The server refuses them too. */
async function validateRefusals() {
  const payload = JSON.parse(
    await readFile(path.join(fixturesDir, "refused.json"), "utf8"),
  );
  let count = 0;
  for (const [schemaName, examples] of Object.entries(payload)) {
    for (const [index, example] of examples.entries()) {
      if (ajv.getSchema(schemaName)(example)) {
        throw new Error(`refused.json:${schemaName}[${index}] is valid`);
      }
      count += 1;
    }
  }
  return count;
}

/** Each vector is a plan, commands with what they are rejected with, and a plan. */
async function validateCommandVectors() {
  const fileName = "backlog-commands.json";
  const vectors = JSON.parse(
    await readFile(path.join(fixturesDir, fileName), "utf8"),
  );
  for (const { name, before, steps, after } of vectors) {
    const label = `${fileName}:${name}`;
    validate("PlanSnapshot", before, `${label}.before`);
    validate("PlanSnapshot", after, `${label}.after`);
    for (const [index, { command, rejected }] of steps.entries()) {
      validate("BacklogCommand", command, `${label}.steps[${index}]`);
      if (rejected !== null) {
        validate("Rejected", { rejected }, `${label}.steps[${index}]`);
      }
    }
  }
  return vectors.length;
}

/** The rules' patterns and limits, against samples that the server judges too. */
async function validateAccountRules() {
  const rules = JSON.parse(
    await readFile(path.join(here, "account-rules.json"), "utf8"),
  );
  const samples = JSON.parse(
    await readFile(path.join(fixturesDir, "account-rules.json"), "utf8"),
  );
  let count = 0;
  for (const [field, examples] of Object.entries(samples)) {
    const isValid = ajv.compile({ type: "string", ...rules[field] });
    for (const [index, { value, rejected }] of examples.entries()) {
      const label = `account-rules.json:${field}[${index}]`;
      if (isValid(value) !== (rejected === null)) {
        throw new Error(`${label} breaks or keeps the rules unexpectedly`);
      }
      if (rejected !== null) {
        validate("RejectionName", rejected, label);
      }
      count += 1;
    }
  }
  return count;
}

async function webProtocolPresent() {
  try {
    await access(path.join(webProtocolDir, "requests.ts"));
    return true;
  } catch {
    return false;
  }
}

async function validateProtocolBuilders() {
  const requests = await import(
    pathToFileURL(path.join(webProtocolDir, "requests.ts")).href
  );
  const samples = JSON.parse(
    await readFile(path.join(fixturesDir, "requests.json"), "utf8"),
  );
  const plan =
    "whorlytail://alice@whorlytail.test/plan/00000000-0000-0000-0000-000000000001";
  const workingData = { idempotencyKey: "key-1", version: 0 };
  const checks = [
    ...samples.PlanCommand.map((command) => [
      "CommandRequest",
      requests.planCommandRequest(command, workingData),
    ]),
    ...samples.BacklogCommand.map((command) => [
      "CommandRequest",
      requests.backlogCommandRequest(plan, command, workingData),
    ]),
    ...[null, 4].flatMap((version) => [
      ["QueryRequest", requests.profileQueryRequest(version)],
      ["QueryRequest", requests.planListQueryRequest(version)],
      ["QueryRequest", requests.snapshotQueryRequest(plan, version)],
    ]),
  ];
  for (const [schema, body] of checks) {
    validate(schema, body, "protocol");
  }
  return checks.length;
}

async function validateStubSamples() {
  for (const sample of stubFaultSamples) {
    validate(sample.schema, sample.value, `stub-fault:${sample.schema}`);
  }
  return stubFaultSamples.length;
}

async function main() {
  await loadSchemas();
  const requestCount = await validateFixtureFile("requests.json");
  const responseCount = await validateFixtureFile("responses.json");
  const refusedCount = await validateRefusals();
  const vectorCount = await validateCommandVectors();
  const ruleCount = await validateAccountRules();
  let protocolCount = 0;
  if (await webProtocolPresent()) {
    protocolCount = await validateProtocolBuilders();
  } else {
    console.log("web protocol builders skipped; web/ is absent");
  }
  const stubCount = await validateStubSamples();
  console.log(
    `validated fixtures requests=${requestCount} responses=${responseCount} refused=${refusedCount} vectors=${vectorCount} rules=${ruleCount} protocol=${protocolCount} stub=${stubCount}`,
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
