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

function recordOf(value, label) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`${label} is not an object`);
  }
  return value;
}

function kindPayload(body, kind, label) {
  const record = recordOf(body, label);
  const keys = Object.keys(record);
  if (keys.length !== 1 || keys[0] !== kind) {
    throw new Error(
      `${label} must be a single-key envelope { ${kind}: … }, got keys ${JSON.stringify(keys)}`,
    );
  }
  return recordOf(record[kind], `${label}.${kind}`);
}

function pickKeys(value, keys) {
  const record = recordOf(value, "pick");
  const next = {};
  for (const key of keys) {
    if (Object.hasOwn(record, key)) next[key] = record[key];
  }
  return next;
}

function withoutKeys(value, keys) {
  const record = recordOf(value, "strip");
  const next = { ...record };
  for (const key of keys) {
    delete next[key];
  }
  return next;
}

/**
 * Working-data commands are command fields + WorkingData (+ optional routing like plan).
 * Validate each part against its sealed schema and ensure no leftover keys.
 */
function validateWorkingDataCommand(schemaName, payload, label, routingKeys) {
  const metaKeys = ["idempotencyKey", "version"];
  const envelopeKeys = [...routingKeys, ...metaKeys];
  const command = withoutKeys(payload, envelopeKeys);
  validate(schemaName, command, `${label}.command`);
  validate("WorkingData", pickKeys(payload, metaKeys), `${label}.workingData`);
  if (routingKeys.includes("plan")) {
    validate("PlanRouting", pickKeys(payload, ["plan"]), `${label}.planRouting`);
  }
  const allowed = new Set([...Object.keys(command), ...envelopeKeys]);
  for (const key of Object.keys(payload)) {
    if (!allowed.has(key)) {
      throw new Error(`${label} has unexpected field ${key}`);
    }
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
    "whorlytail://whorlytail.test/u/alice/plan/00000000-0000-0000-0000-000000000001";
  const workingData = { idempotencyKey: "key-1", version: 0 };

  const checks = [
    ...samples.AccountCommand.map((command) => ({
      kind: "account",
      schema: "AccountCommand",
      body: requests.accountCommandRequest(command),
      mode: "plain",
    })),
    ...samples.ProfileCommand.map((command) => ({
      kind: "profile",
      schema: "ProfileCommand",
      body: requests.profileCommandRequest(command),
      mode: "plain",
    })),
    ...samples.PlanCommand.map((command) => ({
      kind: "plans",
      schema: "PlanCommand",
      body: requests.planCommandRequest(command, workingData),
      mode: "working",
      routingKeys: [],
    })),
    ...samples.BacklogCommand.map((command) => ({
      kind: "plan",
      schema: "BacklogCommand",
      body: requests.backlogCommandRequest(plan, command, workingData),
      mode: "working",
      routingKeys: ["plan"],
    })),
    ...[null, 4].flatMap((version) => [
      {
        kind: "profile",
        schema: "ProfileQueryEnvelope",
        body: requests.profileQueryRequest(version),
        mode: "plain",
      },
      {
        kind: "plans",
        schema: "PlanQueryEnvelope",
        body: requests.planListQueryRequest(version),
        mode: "plain",
      },
      {
        kind: "plan",
        schema: "BacklogQueryEnvelope",
        body: requests.snapshotQueryRequest(plan, version),
        mode: "plain",
      },
    ]),
    {
      kind: "logOut",
      schema: "EmptyObject",
      body: requests.logOutRequest(),
      mode: "plain",
    },
  ];

  for (const check of checks) {
    const payload = kindPayload(
      check.body,
      check.kind,
      `protocol:${check.schema}`,
    );
    if (check.mode === "plain") {
      validate(check.schema, payload, `protocol:${check.schema}`);
    } else {
      validateWorkingDataCommand(
        check.schema,
        payload,
        `protocol:${check.schema}`,
        check.routingKeys,
      );
    }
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
  let protocolCount = 0;
  if (await webProtocolPresent()) {
    protocolCount = await validateProtocolBuilders();
  } else {
    console.log("web protocol builders skipped; web/ is absent");
  }
  const stubCount = await validateStubSamples();
  console.log(
    `validated fixtures requests=${requestCount} responses=${responseCount} protocol=${protocolCount} stub=${stubCount}`,
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
