import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer } from "node:https";
import { faultBody } from "./stub-wire-samples.mjs";
import {
  readPortEnv,
  requiredEnv,
  sendJson,
  sendText,
  serveAppStatic,
} from "./http-respond.mjs";

const port = readPortEnv("PORT");
const allowedOrigin = requiredEnv("ALLOWED_ORIGIN");
const serverName = requiredEnv("SERVER_NAME");
const cert = readFileSync(requiredEnv("CERT"));
const key = readFileSync(requiredEnv("KEY"));
const staticDir = process.env.STATIC_DIR;
const previewStaticDir = process.env.PREVIEW_STATIC_DIR;
const configOverride = readConfigOverride();
const accountRules = JSON.parse(
  readFileSync(new URL("../../wire/account-rules.json", import.meta.url), "utf8"),
);
const sessionMaxAge = 30 * 24 * 60 * 60;
const maxBody = 1_048_576;

let state = freshState();
let gate = Promise.resolve();

const server = createServer({ cert, key }, (req, res) => {
  const arrivedMs = Date.now();
  const path = new URL(req.url ?? "/", "https://127.0.0.1").pathname;
  const queued = path === "/rpc";
  const run = () =>
    handle(req, res, arrivedMs).catch((error) => {
      console.error(error);
      if (!res.headersSent) sendJson(res, 500, { error: { internal: {} } }, {});
    });
  if (!queued) {
    void run();
    return;
  }
  const next = gate.then(run, run);
  gate = next.then(
    () => undefined,
    () => undefined,
  );
});

server.listen(port, "127.0.0.1", () => {
  const invite = [...state.invites].join(", ");
  console.log(
    `whorlytail stub https://127.0.0.1:${String(port)} invite: ${invite}`,
  );
});

function freshState() {
  const invites = new Set();
  const invite = process.env.INVITE;
  if (typeof invite === "string" && invite.length > 0) invites.add(invite);
  return {
    invites,
    accounts: new Map(),
    sessions: new Map(),
    arm: null,
    writeDelayMs: 0,
    queryDelayMs: 0,
    log: [],
  };
}

async function handle(req, res, arrivedMs) {
  const url = new URL(req.url ?? "/", "https://127.0.0.1");
  const path = url.pathname;
  if (req.method === "GET" && path === "/__test/health") {
    sendJson(res, 200, { ok: true }, {});
    return;
  }
  if (req.method === "GET" && path === "/__test/log") {
    sendJson(res, 200, state.log, {});
    return;
  }
  if (req.method === "POST" && path === "/__test/reset") {
    state = freshState();
    state.invites.add("test-invite");
    sendJson(res, 200, { invite: "test-invite" }, {});
    return;
  }
  if (req.method === "POST" && path === "/__test/clear-log") {
    state.log = [];
    sendJson(res, 200, { cleared: true }, {});
    return;
  }
  if (req.method === "POST" && path === "/__test/arm") {
    const body = await jsonBody(req, res);
    if (body === null) return;
    const fault = body.fault;
    if (
      fault !== "sessionExpired" &&
      fault !== "originNotAllowed" &&
      fault !== "rateLimited" &&
      fault !== "serverBusy"
    ) {
      sendJson(res, 400, { error: { malformedRequest: "fault" } }, {});
      return;
    }
    state.arm = fault;
    sendJson(res, 200, { armed: fault }, {});
    return;
  }
  if (req.method === "POST" && path === "/__test/settings") {
    const body = await jsonBody(req, res);
    if (body === null) return;
    if (
      !Number.isInteger(body.writeDelayMs) ||
      body.writeDelayMs < 0 ||
      !Number.isInteger(body.queryDelayMs) ||
      body.queryDelayMs < 0
    ) {
      sendJson(res, 400, { error: { malformedRequest: "settings" } }, {});
      return;
    }
    state.writeDelayMs = body.writeDelayMs;
    state.queryDelayMs = body.queryDelayMs;
    sendJson(
      res,
      200,
      {
        writeDelayMs: state.writeDelayMs,
        queryDelayMs: state.queryDelayMs,
      },
      {},
    );
    return;
  }
  if (req.method === "POST" && path === "/__test/mutate") {
    const body = await jsonBody(req, res);
    if (body === null) return;
    const result = mutate(body);
    sendJson(res, result.status, result.body, {});
    return;
  }
  if (path === "/app/config.json" && configOverride !== null) {
    sendText(res, 200, "application/json; charset=utf-8", configOverride, {});
    return;
  }
  if (req.method === "GET" && (path === "/app" || path.startsWith("/app/"))) {
    serveAppStatic(res, path, "/app", staticDir, false);
    return;
  }
  if (req.method === "POST" && (path === "/rpc" || path === "/query")) {
    await api(req, res, path, arrivedMs);
    return;
  }
  if (req.method === "GET") {
    serveAppStatic(res, path, "", previewStaticDir, false);
    return;
  }
  sendJson(res, 404, { error: { notFound: path } }, {});
}

async function api(req, res, path, arrivedMs) {
  const entry = {
    path,
    arrivedMs,
    finishedMs: null,
    command: null,
    query: null,
    requestVersion: null,
    status: null,
    responseHasResult: null,
    responseVersion: null,
    idempotencyKey: null,
    blocker: null,
    blocked: null,
    child: null,
    parent: null,
  };
  state.log.push(entry);
  const finish = (status, body, headers) => {
    entry.finishedMs = Date.now();
    entry.status = status;
    entry.responseHasResult =
      body !== null &&
      typeof body === "object" &&
      Object.hasOwn(body, "result");
    entry.responseVersion =
      body !== null &&
      typeof body === "object" &&
      Number.isInteger(body.version)
        ? body.version
        : null;
    sendJson(res, status, body, headers === undefined ? {} : headers);
  };
  if (!jsonContentType(req.headers["content-type"])) {
    finish(415, {
      error: { unsupportedMediaType: req.headers["content-type"] ?? null },
    });
    return;
  }
  const body = await jsonBody(req, res);
  if (body === null) {
    entry.finishedMs = Date.now();
    entry.status = 400;
    return;
  }
  const kind = requestKind(body);
  if (kind === null) {
    finish(400, {
      error: { malformedRequest: "expected exactly one request kind" },
    });
    return;
  }
  entry.command =
    typeof kind.fields.command === "string"
      ? kind.fields.command
      : kind.name === "logOut"
        ? "logOut"
        : null;
  entry.query =
    typeof kind.fields.query === "string" ? kind.fields.query : null;
  if (typeof kind.fields.version === "number")
    entry.requestVersion = kind.fields.version;
  entry.idempotencyKey =
    typeof kind.fields.idempotencyKey === "string"
      ? kind.fields.idempotencyKey
      : null;
  const edge =
    kind.fields.edge !== null &&
    typeof kind.fields.edge === "object" &&
    !Array.isArray(kind.fields.edge)
      ? kind.fields.edge
      : null;
  entry.blocker =
    edge !== null && typeof edge.blocker === "string" ? edge.blocker : null;
  entry.blocked =
    edge !== null && typeof edge.blocked === "string" ? edge.blocked : null;
  entry.child =
    typeof kind.fields.child === "string" ? kind.fields.child : null;
  entry.parent =
    typeof kind.fields.parent === "string" ? kind.fields.parent : null;
  if (state.arm !== null) {
    const fault = state.arm;
    state.arm = null;
    finish(faultStatus(fault), faultBody(fault), faultHeaders(fault));
    return;
  }
  if (path === "/rpc" && kind.name === "account") {
    accountCommand(req, kind.fields, finish);
    return;
  }
  if (needsOrigin(req, kind) && req.headers.origin !== allowedOrigin) {
    finish(403, { error: { originNotAllowed: {} } });
    return;
  }
  const username = sessionUser(req);
  if (kind.name !== "account" && username === null) {
    if (
      state.queryDelayMs > 0 &&
      kind.name === "profile" &&
      kind.fields.query === "account"
    )
      await delay(state.queryDelayMs);
    finish(401, { error: { unauthorized: {} } });
    return;
  }
  if (path === "/rpc") await rpc(req, username, kind, finish);
  else await query(username, kind, finish);
}

function accountCommand(req, fields, finish) {
  if (
    fields.deliverSessionAs === "cookie" &&
    req.headers.origin !== allowedOrigin
  ) {
    finish(403, { error: { originNotAllowed: {} } });
    return;
  }
  if (fields.command === "signUp") {
    signUp(fields, finish);
    return;
  }
  if (fields.command === "logIn") {
    logIn(fields, finish);
    return;
  }
  finish(400, { error: { malformedRequest: "unknown account command" } });
}

function signUp(fields, finish) {
  const username = fields.username;
  const password = fields.password;
  const timeZone = fields.timeZone;
  const invite = fields.invite;
  if (
    typeof username !== "string" ||
    typeof password !== "string" ||
    typeof timeZone !== "string" ||
    typeof invite !== "string"
  ) {
    finish(400, { error: { malformedRequest: "signUp" } });
    return;
  }
  if (!new RegExp(accountRules.username.pattern, "u").test(username)) {
    finish(400, { rejected: "usernameInvalid" });
    return;
  }
  const length = [...password].length;
  if (length < accountRules.password.minLength) {
    finish(422, { rejected: "passwordTooShort" });
    return;
  }
  if (length > accountRules.password.maxLength) {
    finish(422, { rejected: "passwordTooLong" });
    return;
  }
  if (!/^(?:UTC|[A-Za-z0-9_+-]+(?:\/[A-Za-z0-9_+-]+)+)$/.test(timeZone)) {
    finish(400, { rejected: "timeZoneInvalid" });
    return;
  }
  if (!state.invites.has(invite)) {
    finish(422, { rejected: "inviteInvalid" });
    return;
  }
  if (state.accounts.has(username)) {
    finish(409, { rejected: "usernameTaken" });
    return;
  }
  state.invites.delete(invite);
  state.accounts.set(username, {
    password,
    timeZone,
    revision: 0,
    receipts: new Map(),
    plans: new Map(),
  });
  finish(
    200,
    { accepted: null },
    { "set-cookie": sessionCookie(startSession(username), sessionMaxAge) },
  );
}

function logIn(fields, finish) {
  const username = fields.username;
  const password = fields.password;
  if (typeof username !== "string" || typeof password !== "string") {
    finish(400, { error: { malformedRequest: "logIn" } });
    return;
  }
  const account = state.accounts.get(username);
  if (account === undefined || account.password !== password) {
    finish(401, { rejected: "invalidCredentials" });
    return;
  }
  finish(
    200,
    { accepted: null },
    { "set-cookie": sessionCookie(startSession(username), sessionMaxAge) },
  );
}

async function rpc(req, username, kind, finish) {
  if (kind.name === "logOut") {
    const token = readCookie(req.headers.cookie);
    if (token !== null) state.sessions.delete(token);
    finish(200, { accepted: null }, { "set-cookie": sessionCookie("", 0) });
    return;
  }
  if (kind.name === "plans" && kind.fields.command === "createPlan") {
    await delay(state.writeDelayMs);
    createPlan(username, kind.fields, finish);
    return;
  }
  if (kind.name === "plans" && typeof kind.fields.command === "string") {
    await delay(state.writeDelayMs);
    changePlan(username, kind.fields, finish);
    return;
  }
  if (kind.name === "plan" && typeof kind.fields.command === "string") {
    await delay(state.writeDelayMs);
    planWrite(username, kind.fields, finish);
    return;
  }
  finish(400, { error: { malformedRequest: "unknown request kind" } });
}

function createPlan(username, fields, finish) {
  const account = state.accounts.get(username);
  const plan = typeof fields.plan === "string" ? fields.plan : "";
  const name = fields.name;
  const key = checkedKey(fields.idempotencyKey);
  const version = versionOf(fields.version);
  const parsed = parsePlanUri(plan);
  if (
    account === undefined ||
    typeof name !== "string" ||
    key === null ||
    version === null ||
    parsed === null
  ) {
    finish(400, { error: { malformedRequest: "createPlan" } });
    return;
  }
  if (parsed.user !== username || parsed.server !== serverName) {
    finish(400, { error: { uri: { malformedUri: plan } } });
    return;
  }
  const stored = account.receipts.get(key);
  if (stored !== undefined) {
    finish(200, { accepted: null, version: stored });
    return;
  }
  if (version !== account.revision) {
    finish(412, { error: { versionMismatch: { version: account.revision } } });
    return;
  }
  const existing = account.plans.get(plan);
  if (existing !== undefined && existing.name !== name) {
    finish(409, { rejected: "planIdTaken", version: account.revision });
    return;
  }
  if (existing === undefined) {
    account.plans.set(plan, {
      name,
      createdAt: new Date().toISOString(),
      timeZone: null,
      accent: null,
      version: 0,
      goals: new Map(),
      blocks: new Map(),
      parents: new Map(),
      trackOrder: [],
      cycles: new Map(),
      schedule: new Map(),
      dues: new Map(),
      cycleReviews: new Map(),
      goalOutcomes: new Map(),
      trackScales: new Map(),
      receipts: new Map(),
    });
    account.revision += 1;
  }
  account.receipts.set(key, account.revision);
  finish(200, { accepted: null, version: account.revision });
}

function wireEnum(name) {
  const schema = JSON.parse(readFileSync(new URL(`../../wire/schema/${name}.json`, import.meta.url), "utf8"));
  return schema.oneOf.map((option) => option.const);
}

const PLAN_ACCENTS = wireEnum("PlanAccent");
const TRACK_SCALES = wireEnum("TrackScale");

function changePlan(username, fields, finish) {
  const account = state.accounts.get(username);
  const key = checkedKey(fields.idempotencyKey);
  const version = versionOf(fields.version);
  const changes = {
    renamePlan: typeof fields.name === "string" ? (plan) => { plan.name = fields.name; } : null,
    setPlanTimeZone: typeof fields.timeZone === "string" ? (plan) => { plan.timeZone = fields.timeZone; } : null,
    clearPlanTimeZone: (plan) => { plan.timeZone = null; },
    setPlanAccent: PLAN_ACCENTS.includes(fields.accent) ? (plan) => { plan.accent = fields.accent; } : null,
    clearPlanAccent: (plan) => { plan.accent = null; },
    deletePlan: () => { account.plans.delete(fields.plan); },
  };
  const change = Object.hasOwn(changes, fields.command) ? changes[fields.command] : null;
  if (account === undefined || change === null || key === null || version === null) {
    finish(400, { error: { malformedRequest: "plans" } });
    return;
  }
  const stored = account.receipts.get(key);
  if (stored !== undefined) {
    finish(200, { accepted: null, version: stored });
    return;
  }
  if (version !== account.revision) {
    finish(412, { error: { versionMismatch: { version: account.revision } } });
    return;
  }
  const plan = account.plans.get(fields.plan);
  if (plan === undefined) {
    finish(404, { rejected: "unknownPlan", version: account.revision });
    return;
  }
  change(plan);
  account.revision += 1;
  account.receipts.set(key, account.revision);
  finish(200, { accepted: null, version: account.revision });
}

function planWrite(username, fields, finish) {
  const located = locatePlan(username, fields.plan);
  if (located.kind === "malformed") {
    finish(400, { error: { malformedRequest: "plan" } });
    return;
  }
  if (located.kind === "missing") {
    finish(404, { error: { planNotFound: fields.plan } });
    return;
  }
  const key = checkedKey(fields.idempotencyKey);
  const version = versionOf(fields.version);
  if (key === null || version === null) {
    finish(400, { error: { malformedRequest: "plan" } });
    return;
  }
  const plan = located.plan;
  const stored = plan.receipts.get(key);
  if (stored !== undefined) {
    finish(200, { accepted: null, version: stored });
    return;
  }
  if (version !== plan.version) {
    finish(412, { error: { versionMismatch: { version: plan.version } } });
    return;
  }
  const applied = applyGoalCommand(fields.plan, plan, fields);
  if (applied.kind === "malformed") {
    finish(400, { error: { malformedRequest: applied.message } });
    return;
  }
  if (applied.kind === "refused") {
    finish(422, { rejected: applied.rejected, version: plan.version });
    return;
  }
  plan.version += 1;
  plan.receipts.set(key, plan.version);
  finish(200, { accepted: null, version: plan.version });
}

async function query(username, kind, finish) {
  if (
    kind.name === "plan" &&
    (kind.fields.query === "goals" ||
      kind.fields.query === "blocks" ||
      kind.fields.query === "parents" ||
      kind.fields.query === "tracks" ||
      kind.fields.query === "schedule" ||
      kind.fields.query === "dues" ||
      kind.fields.query === "snapshot")
  ) {
    await delay(state.queryDelayMs);
  }
  if (kind.name === "profile" && kind.fields.query === "account") {
    const account = state.accounts.get(username);
    if (account === undefined) {
      finish(401, { error: { unauthorized: {} } });
      return;
    }
    const requested = requestedVersion(kind.fields);
    if (!requested.ok) {
      finish(400, { error: { malformedRequest: "version" } });
      return;
    }
    finish(
      200,
      readBody(requested.version, account.revision, {
        username,
        timeZone: account.timeZone,
        email: null,
      }),
    );
    return;
  }
  if (kind.name === "plans" && kind.fields.query === "listPlans") {
    const account = state.accounts.get(username);
    if (account === undefined) {
      finish(401, { error: { unauthorized: {} } });
      return;
    }
    const requested = requestedVersion(kind.fields);
    if (!requested.ok) {
      finish(400, { error: { malformedRequest: "version" } });
      return;
    }
    const plans = [...account.plans.entries()]
      .map(([plan, record]) => ({
        plan,
        name: record.name,
        createdAt: record.createdAt,
        timeZone: record.timeZone,
        effectiveTimeZone: record.timeZone ?? account.timeZone,
        accent: record.accent,
      }))
      .sort((left, right) => {
        if (left.createdAt < right.createdAt) return -1;
        if (left.createdAt > right.createdAt) return 1;
        if (left.plan < right.plan) return -1;
        if (left.plan > right.plan) return 1;
        return 0;
      });
    finish(200, readBody(requested.version, account.revision, plans));
    return;
  }
  if (kind.name === "plan" && kind.fields.query === "goals") {
    const located = locatePlan(username, kind.fields.plan);
    if (located.kind === "malformed") {
      finish(400, { error: { malformedRequest: "goals" } });
      return;
    }
    if (located.kind === "missing") {
      finish(404, { error: { planNotFound: kind.fields.plan } });
      return;
    }
    const requested = requestedVersion(kind.fields);
    if (!requested.ok) {
      finish(400, { error: { malformedRequest: "version" } });
      return;
    }
    finish(
      200,
      readBody(
        requested.version,
        located.plan.version,
        encodeGoalList(located.plan.goals),
      ),
    );
    return;
  }
  if (kind.name === "plan" && kind.fields.query === "blocks") {
    const located = locatePlan(username, kind.fields.plan);
    if (located.kind === "malformed") {
      finish(400, { error: { malformedRequest: "blocks" } });
      return;
    }
    if (located.kind === "missing") {
      finish(404, { error: { planNotFound: kind.fields.plan } });
      return;
    }
    const requested = requestedVersion(kind.fields);
    if (!requested.ok) {
      finish(400, { error: { malformedRequest: "version" } });
      return;
    }
    finish(
      200,
      readBody(
        requested.version,
        located.plan.version,
        encodeBlockList(located.plan.blocks),
      ),
    );
    return;
  }
  if (kind.name === "plan" && kind.fields.query === "parents") {
    const located = locatePlan(username, kind.fields.plan);
    if (located.kind === "malformed") {
      finish(400, { error: { malformedRequest: "parents" } });
      return;
    }
    if (located.kind === "missing") {
      finish(404, { error: { planNotFound: kind.fields.plan } });
      return;
    }
    const requested = requestedVersion(kind.fields);
    if (!requested.ok) {
      finish(400, { error: { malformedRequest: "version" } });
      return;
    }
    finish(
      200,
      readBody(
        requested.version,
        located.plan.version,
        encodeParentList(located.plan.parents),
      ),
    );
    return;
  }
  if (kind.name === "plan" && kind.fields.query === "tracks") {
    const located = locatePlan(username, kind.fields.plan);
    if (located.kind === "malformed") {
      finish(400, { error: { malformedRequest: "tracks" } });
      return;
    }
    if (located.kind === "missing") {
      finish(404, { error: { planNotFound: kind.fields.plan } });
      return;
    }
    const requested = requestedVersion(kind.fields);
    if (!requested.ok) {
      finish(400, { error: { malformedRequest: "version" } });
      return;
    }
    finish(
      200,
      readBody(
        requested.version,
        located.plan.version,
        encodeTrackList(located.plan),
      ),
    );
    return;
  }
  if (kind.name === "plan" && kind.fields.query === "schedule") {
    const located = locatePlan(username, kind.fields.plan);
    if (located.kind === "malformed") {
      finish(400, { error: { malformedRequest: "schedule" } });
      return;
    }
    if (located.kind === "missing") {
      finish(404, { error: { planNotFound: kind.fields.plan } });
      return;
    }
    const requested = requestedVersion(kind.fields);
    if (!requested.ok) {
      finish(400, { error: { malformedRequest: "version" } });
      return;
    }
    finish(
      200,
      readBody(
        requested.version,
        located.plan.version,
        encodeScheduleList(located.plan.schedule),
      ),
    );
    return;
  }
  if (kind.name === "plan" && kind.fields.query === "dues") {
    const located = locatePlan(username, kind.fields.plan);
    if (located.kind === "malformed") {
      finish(400, { error: { malformedRequest: "dues" } });
      return;
    }
    if (located.kind === "missing") {
      finish(404, { error: { planNotFound: kind.fields.plan } });
      return;
    }
    const requested = requestedVersion(kind.fields);
    if (!requested.ok) {
      finish(400, { error: { malformedRequest: "version" } });
      return;
    }
    finish(
      200,
      readBody(
        requested.version,
        located.plan.version,
        encodeDueList(located.plan.dues),
      ),
    );
    return;
  }
  if (kind.name === "plan" && kind.fields.query === "snapshot") {
    const located = locatePlan(username, kind.fields.plan);
    if (located.kind === "malformed") {
      finish(400, { error: { malformedRequest: "snapshot" } });
      return;
    }
    if (located.kind === "missing") {
      finish(404, { error: { planNotFound: kind.fields.plan } });
      return;
    }
    const requested = requestedVersion(kind.fields);
    if (!requested.ok) {
      finish(400, { error: { malformedRequest: "version" } });
      return;
    }
    finish(
      200,
      readBody(requested.version, located.plan.version, {
        goals: encodeGoalList(located.plan.goals),
        blocks: encodeBlockList(located.plan.blocks),
        parents: encodeParentList(located.plan.parents),
        tracks: encodeTrackList(located.plan),
        schedule: encodeScheduleList(located.plan.schedule),
        dues: encodeDueList(located.plan.dues),
        cycleReviews: encodeCycleReviewList(located.plan.cycleReviews),
        goalOutcomes: encodeGoalOutcomeList(located.plan.goalOutcomes),
        trackScales: [...located.plan.trackScales.entries()].map(([track, scale]) => ({ track, scale })),
      }),
    );
    return;
  }
  finish(400, { error: { malformedRequest: "unknown query kind" } });
}

function mutate(body) {
  if (
    typeof body.username !== "string" ||
    typeof body.plan !== "string" ||
    typeof body.goal !== "string"
  ) {
    return { status: 400, body: { error: { malformedRequest: "mutate" } } };
  }
  const account = state.accounts.get(body.username);
  if (account === undefined)
    return { status: 404, body: { missing: "account" } };
  const plan = account.plans.get(body.plan);
  if (plan === undefined) return { status: 404, body: { missing: "plan" } };
  const applied = applyGoalCommand(body.plan, plan, {
    command: body.op,
    goal: body.goal,
    title: body.title,
    description: body.description,
  });
  if (applied.kind !== "applied")
    return { status: 400, body: { error: { malformedRequest: "mutate" } } };
  plan.version += 1;
  plan.receipts.set(`mutate-${randomUUID()}`, plan.version);
  return { status: 200, body: { version: plan.version } };
}

function applyGoalCommand(planUri, plan, fields) {
  if (fields.command === "bulk") {
    return applyBulkCommand(planUri, plan, fields);
  }
  if (
    fields.command === "addDependencyEdge" ||
    fields.command === "removeDependencyEdge"
  ) {
    return applyDependencyCommand(planUri, plan, fields);
  }
  if (fields.command === "setParent" || fields.command === "unsetParent") {
    return applyParentCommand(planUri, plan, fields);
  }
  if (
    fields.command === "addTrack" ||
    fields.command === "removeTrack" ||
    fields.command === "moveTrack" ||
    fields.command === "setTrackScale" ||
    fields.command === "unsetTrackScale" ||
    fields.command === "addCycle" ||
    fields.command === "removeCycle" ||
    fields.command === "setCycleInterval" ||
    fields.command === "moveCycle" ||
    fields.command === "setSchedule" ||
    fields.command === "unsetSchedule" ||
    fields.command === "setDue" ||
    fields.command === "unsetDue" ||
    fields.command === "setCycleOutcome" ||
    fields.command === "setGoalOutcome" ||
    fields.command === "appendCycleRemark" ||
    fields.command === "removeCycleRemark" ||
    fields.command === "finishCycle" ||
    fields.command === "unfinishCycle"
  ) {
    return applyPlanStructureCommand(planUri, plan, fields);
  }
  const goal = fields.goal;
  if (
    typeof planUri !== "string" ||
    typeof goal !== "string" ||
    !goal.startsWith(`${planUri}/goal/`)
  ) {
    return { kind: "malformed", message: "goal" };
  }
  if (fields.command === "setGoal") {
    if (
      typeof fields.title !== "string" ||
      typeof fields.description !== "string" ||
      typeof goal !== "string"
    ) {
      return { kind: "malformed", message: "setGoal" };
    }
    const existing = plan.goals.get(goal);
    plan.goals.set(goal, {
      title: fields.title,
      description: fields.description,
      state: existing === undefined ? "needsAction" : existing.state,
    });
    return { kind: "applied" };
  }
  if (fields.command === "removeGoal") {
    if (typeof goal !== "string")
      return { kind: "malformed", message: "removeGoal" };
    plan.goals.delete(goal);
    deleteEdgesTouching(plan, goal);
    deleteParentsTouching(plan, goal);
    plan.schedule.delete(goal);
    plan.dues.delete(goal);
    plan.goalOutcomes.delete(goal);
    return { kind: "applied" };
  }
  if (fields.command === "setState") {
    if (typeof goal !== "string" || !isState(fields.state))
      return { kind: "malformed", message: "setState" };
    const existing = plan.goals.get(goal);
    if (existing === undefined)
      return { kind: "refused", rejected: { goalNotFound: goal } };
    plan.goals.set(goal, {
      title: existing.title,
      description: existing.description,
      state: fields.state,
    });
    return { kind: "applied" };
  }
  return { kind: "malformed", message: "command" };
}

function applyBulkCommand(planUri, plan, fields) {
  if (!Array.isArray(fields.commands)) {
    return { kind: "malformed", message: "bulk" };
  }
  const snapshot = snapshotPlan(plan);
  for (const [index, entry] of fields.commands.entries()) {
    if (
      entry === null ||
      typeof entry !== "object" ||
      Array.isArray(entry) ||
      typeof entry.command !== "string"
    ) {
      restorePlan(plan, snapshot);
      return { kind: "malformed", message: "bulk" };
    }
    if (entry.command === "bulk") {
      restorePlan(plan, snapshot);
      return {
        kind: "refused",
        rejected: {
          commandFailed: { index, nestedBulk: {} },
        },
      };
    }
    const applied = applyGoalCommand(planUri, plan, entry);
    if (applied.kind === "malformed") {
      restorePlan(plan, snapshot);
      return applied;
    }
    if (applied.kind === "refused") {
      restorePlan(plan, snapshot);
      const detail =
        typeof applied.rejected === "object" &&
        applied.rejected !== null &&
        !Array.isArray(applied.rejected)
          ? applied.rejected
          : { rejected: applied.rejected };
      return {
        kind: "refused",
        rejected: { commandFailed: { index, ...detail } },
      };
    }
  }
  return { kind: "applied" };
}

function snapshotPlan(plan) {
  return {
    goals: new Map(
      [...plan.goals.entries()].map(([goal, record]) => [
        goal,
        {
          title: record.title,
          description: record.description,
          state: record.state,
        },
      ]),
    ),
    blocks: new Map(
      [...plan.blocks.entries()].map(([blocker, blocked]) => [
        blocker,
        new Set(blocked),
      ]),
    ),
    parents: new Map(plan.parents),
    trackOrder: [...plan.trackOrder],
    cycles: new Map(
      [...plan.cycles.entries()].map(([cycle, record]) => [
        cycle,
        { track: record.track, interval: record.interval },
      ]),
    ),
    schedule: new Map(plan.schedule),
    dues: new Map(plan.dues),
    cycleReviews: new Map(
      [...plan.cycleReviews.entries()].map(([cycle, review]) => [
        cycle,
        {
          outcome: review.outcome,
          remarks: review.remarks.map((remark) => ({
            atMs: remark.atMs,
            text: remark.text,
          })),
          finished: review.finished,
        },
      ]),
    ),
    goalOutcomes: new Map(plan.goalOutcomes),
    trackScales: new Map(plan.trackScales),
  };
}

function restorePlan(plan, snapshot) {
  plan.goals = snapshot.goals;
  plan.blocks = snapshot.blocks;
  plan.parents = snapshot.parents;
  plan.trackOrder = snapshot.trackOrder;
  plan.cycles = snapshot.cycles;
  plan.schedule = snapshot.schedule;
  plan.dues = snapshot.dues;
  plan.cycleReviews = snapshot.cycleReviews;
  plan.goalOutcomes = snapshot.goalOutcomes;
  plan.trackScales = snapshot.trackScales;
}

function applyPlanStructureCommand(planUri, plan, fields) {
  if (fields.command === "addTrack") {
    if (
      typeof fields.track !== "string" ||
      !fields.track.startsWith(`${planUri}/track/`) ||
      !Number.isInteger(fields.index)
    ) {
      return { kind: "malformed", message: "addTrack" };
    }
    if (
      plan.trackOrder.includes(fields.track) ||
      fields.index < 0 ||
      fields.index > plan.trackOrder.length
    ) {
      return { kind: "refused", rejected: { trackIndexInvalid: fields.index } };
    }
    plan.trackOrder.splice(fields.index, 0, fields.track);
    return { kind: "applied" };
  }
  if (fields.command === "removeTrack") {
    if (
      typeof fields.track !== "string" ||
      !fields.track.startsWith(`${planUri}/track/`)
    ) {
      return { kind: "malformed", message: "removeTrack" };
    }
    if (!plan.trackOrder.includes(fields.track)) return { kind: "applied" };
    for (const record of plan.cycles.values()) {
      if (record.track === fields.track) {
        return {
          kind: "refused",
          rejected: { trackNotEmpty: fields.track },
        };
      }
    }
    plan.trackOrder = plan.trackOrder.filter((track) => track !== fields.track);
    plan.trackScales.delete(fields.track);
    return { kind: "applied" };
  }
  if (fields.command === "setTrackScale" || fields.command === "unsetTrackScale") {
    if (
      typeof fields.track !== "string" ||
      !fields.track.startsWith(`${planUri}/track/`)
    ) {
      return { kind: "malformed", message: fields.command };
    }
    if (fields.command === "unsetTrackScale") {
      plan.trackScales.delete(fields.track);
      return { kind: "applied" };
    }
    if (!TRACK_SCALES.includes(fields.scale)) {
      return { kind: "malformed", message: "setTrackScale" };
    }
    if (!plan.trackOrder.includes(fields.track)) {
      return { kind: "refused", rejected: { trackNotFound: fields.track } };
    }
    plan.trackScales.set(fields.track, fields.scale);
    return { kind: "applied" };
  }
  if (fields.command === "moveTrack") {
    if (
      typeof fields.track !== "string" ||
      !fields.track.startsWith(`${planUri}/track/`) ||
      !Number.isInteger(fields.index)
    ) {
      return { kind: "malformed", message: "moveTrack" };
    }
    if (!plan.trackOrder.includes(fields.track)) {
      return { kind: "refused", rejected: { trackNotFound: fields.track } };
    }
    const without = plan.trackOrder.filter((track) => track !== fields.track);
    if (fields.index < 0 || fields.index > without.length) {
      return { kind: "refused", rejected: { trackIndexInvalid: fields.index } };
    }
    without.splice(fields.index, 0, fields.track);
    plan.trackOrder = without;
    return { kind: "applied" };
  }
  if (fields.command === "addCycle") {
    if (
      typeof fields.track !== "string" ||
      !fields.track.startsWith(`${planUri}/track/`) ||
      typeof fields.cycle !== "string" ||
      !fields.cycle.startsWith(`${planUri}/cycle/`) ||
      !isInterval(fields.interval)
    ) {
      return { kind: "malformed", message: "addCycle" };
    }
    if (!plan.trackOrder.includes(fields.track)) {
      return { kind: "refused", rejected: { trackNotFound: fields.track } };
    }
    if (plan.cycles.has(fields.cycle)) {
      return {
        kind: "refused",
        rejected: { cycleAlreadyExists: fields.cycle },
      };
    }
    plan.cycles.set(fields.cycle, {
      track: fields.track,
      interval: fields.interval,
    });
    return { kind: "applied" };
  }
  if (fields.command === "removeCycle") {
    if (
      typeof fields.cycle !== "string" ||
      !fields.cycle.startsWith(`${planUri}/cycle/`)
    ) {
      return { kind: "malformed", message: "removeCycle" };
    }
    plan.cycles.delete(fields.cycle);
    plan.cycleReviews.delete(fields.cycle);
    for (const [goal, cycle] of [...plan.schedule.entries()]) {
      if (cycle === fields.cycle) plan.schedule.delete(goal);
    }
    return { kind: "applied" };
  }
  if (fields.command === "setCycleInterval") {
    if (
      typeof fields.cycle !== "string" ||
      !fields.cycle.startsWith(`${planUri}/cycle/`) ||
      !isInterval(fields.interval)
    ) {
      return { kind: "malformed", message: "setCycleInterval" };
    }
    const existing = plan.cycles.get(fields.cycle);
    if (existing === undefined) {
      return { kind: "refused", rejected: { cycleNotFound: fields.cycle } };
    }
    plan.cycles.set(fields.cycle, {
      track: existing.track,
      interval: fields.interval,
    });
    return { kind: "applied" };
  }
  if (fields.command === "moveCycle") {
    if (
      typeof fields.cycle !== "string" ||
      !fields.cycle.startsWith(`${planUri}/cycle/`) ||
      typeof fields.track !== "string" ||
      !fields.track.startsWith(`${planUri}/track/`)
    ) {
      return { kind: "malformed", message: "moveCycle" };
    }
    const existing = plan.cycles.get(fields.cycle);
    if (existing === undefined) {
      return { kind: "refused", rejected: { cycleNotFound: fields.cycle } };
    }
    if (!plan.trackOrder.includes(fields.track)) {
      return { kind: "refused", rejected: { trackNotFound: fields.track } };
    }
    plan.cycles.set(fields.cycle, {
      track: fields.track,
      interval: existing.interval,
    });
    return { kind: "applied" };
  }
  if (fields.command === "setSchedule") {
    const placement = fields.placement;
    if (
      placement === null ||
      typeof placement !== "object" ||
      Array.isArray(placement) ||
      typeof placement.goal !== "string" ||
      typeof placement.cycle !== "string" ||
      !placement.goal.startsWith(`${planUri}/goal/`) ||
      !placement.cycle.startsWith(`${planUri}/cycle/`)
    ) {
      return { kind: "malformed", message: "setSchedule" };
    }
    if (!plan.goals.has(placement.goal)) {
      return { kind: "refused", rejected: { goalNotFound: placement.goal } };
    }
    if (!plan.cycles.has(placement.cycle)) {
      return { kind: "refused", rejected: { cycleNotFound: placement.cycle } };
    }
    plan.schedule.set(placement.goal, placement.cycle);
    return { kind: "applied" };
  }
  if (fields.command === "unsetSchedule") {
    if (
      typeof fields.goal !== "string" ||
      !fields.goal.startsWith(`${planUri}/goal/`)
    ) {
      return { kind: "malformed", message: "unsetSchedule" };
    }
    plan.schedule.delete(fields.goal);
    return { kind: "applied" };
  }
  if (fields.command === "setDue") {
    if (
      typeof fields.goal !== "string" ||
      !fields.goal.startsWith(`${planUri}/goal/`) ||
      !isDateTime(fields.due)
    ) {
      return { kind: "malformed", message: "setDue" };
    }
    if (!plan.goals.has(fields.goal)) {
      return { kind: "refused", rejected: { goalNotFound: fields.goal } };
    }
    plan.dues.set(fields.goal, fields.due);
    return { kind: "applied" };
  }
  if (fields.command === "unsetDue") {
    if (
      typeof fields.goal !== "string" ||
      !fields.goal.startsWith(`${planUri}/goal/`)
    ) {
      return { kind: "malformed", message: "unsetDue" };
    }
    plan.dues.delete(fields.goal);
    return { kind: "applied" };
  }
  if (fields.command === "setCycleOutcome") {
    if (
      typeof fields.cycle !== "string" ||
      !fields.cycle.startsWith(`${planUri}/cycle/`) ||
      typeof fields.outcome !== "string"
    ) {
      return { kind: "malformed", message: "setCycleOutcome" };
    }
    if (!plan.cycles.has(fields.cycle)) {
      return { kind: "refused", rejected: { cycleNotFound: fields.cycle } };
    }
    const review = cycleReviewOf(plan, fields.cycle);
    storeCycleReview(plan, fields.cycle, {
      outcome: fields.outcome,
      remarks: review.remarks,
      finished: review.finished,
    });
    return { kind: "applied" };
  }
  if (fields.command === "setGoalOutcome") {
    if (
      typeof fields.goal !== "string" ||
      !fields.goal.startsWith(`${planUri}/goal/`) ||
      typeof fields.outcome !== "string"
    ) {
      return { kind: "malformed", message: "setGoalOutcome" };
    }
    if (!plan.goals.has(fields.goal)) {
      return { kind: "refused", rejected: { goalNotFound: fields.goal } };
    }
    if (fields.outcome.length === 0) plan.goalOutcomes.delete(fields.goal);
    else plan.goalOutcomes.set(fields.goal, fields.outcome);
    return { kind: "applied" };
  }
  if (fields.command === "appendCycleRemark") {
    const remark = fields.remark;
    if (
      typeof fields.cycle !== "string" ||
      !fields.cycle.startsWith(`${planUri}/cycle/`) ||
      remark === null ||
      typeof remark !== "object" ||
      Array.isArray(remark) ||
      !Number.isInteger(remark.atMs) ||
      typeof remark.text !== "string"
    ) {
      return { kind: "malformed", message: "appendCycleRemark" };
    }
    if (!plan.cycles.has(fields.cycle)) {
      return { kind: "refused", rejected: { cycleNotFound: fields.cycle } };
    }
    const review = cycleReviewOf(plan, fields.cycle);
    storeCycleReview(plan, fields.cycle, {
      outcome: review.outcome,
      remarks: [...review.remarks, { atMs: remark.atMs, text: remark.text }],
      finished: review.finished,
    });
    return { kind: "applied" };
  }
  if (fields.command === "removeCycleRemark") {
    const remark = fields.remark;
    if (
      typeof fields.cycle !== "string" ||
      !fields.cycle.startsWith(`${planUri}/cycle/`) ||
      remark === null ||
      typeof remark !== "object" ||
      Array.isArray(remark) ||
      !Number.isInteger(remark.atMs) ||
      typeof remark.text !== "string"
    ) {
      return { kind: "malformed", message: "removeCycleRemark" };
    }
    if (!plan.cycles.has(fields.cycle)) return { kind: "applied" };
    const review = cycleReviewOf(plan, fields.cycle);
    const remarks = [...review.remarks];
    let match = -1;
    for (let index = remarks.length - 1; index >= 0; index -= 1) {
      const current = remarks[index];
      if (
        current !== undefined &&
        current.atMs === remark.atMs &&
        current.text === remark.text
      ) {
        match = index;
        break;
      }
    }
    if (match >= 0) remarks.splice(match, 1);
    storeCycleReview(plan, fields.cycle, {
      outcome: review.outcome,
      remarks,
      finished: review.finished,
    });
    return { kind: "applied" };
  }
  if (fields.command === "finishCycle") {
    if (
      typeof fields.cycle !== "string" ||
      !fields.cycle.startsWith(`${planUri}/cycle/`)
    ) {
      return { kind: "malformed", message: "finishCycle" };
    }
    if (!plan.cycles.has(fields.cycle)) {
      return { kind: "refused", rejected: { cycleNotFound: fields.cycle } };
    }
    const review = cycleReviewOf(plan, fields.cycle);
    storeCycleReview(plan, fields.cycle, {
      outcome: review.outcome,
      remarks: review.remarks,
      finished: true,
    });
    return { kind: "applied" };
  }
  if (fields.command === "unfinishCycle") {
    if (
      typeof fields.cycle !== "string" ||
      !fields.cycle.startsWith(`${planUri}/cycle/`)
    ) {
      return { kind: "malformed", message: "unfinishCycle" };
    }
    if (!plan.cycles.has(fields.cycle)) return { kind: "applied" };
    const review = cycleReviewOf(plan, fields.cycle);
    storeCycleReview(plan, fields.cycle, {
      outcome: review.outcome,
      remarks: review.remarks,
      finished: false,
    });
    return { kind: "applied" };
  }
  return { kind: "malformed", message: "command" };
}

function cycleReviewOf(plan, cycle) {
  const existing = plan.cycleReviews.get(cycle);
  if (existing !== undefined) return existing;
  return { outcome: "", remarks: [], finished: false };
}

function storeCycleReview(plan, cycle, review) {
  if (
    review.outcome.length === 0 &&
    review.remarks.length === 0 &&
    review.finished === false
  ) {
    plan.cycleReviews.delete(cycle);
    return;
  }
  plan.cycleReviews.set(cycle, review);
}

function encodeGoalList(goals) {
  return [...goals.entries()]
    .map(([goal, record]) => ({
      goal,
      state: record.state,
      title: record.title,
      description: record.description,
    }))
    .sort((left, right) =>
      left.goal < right.goal ? -1 : left.goal > right.goal ? 1 : 0,
    );
}

function encodeTrackList(plan) {
  return plan.trackOrder.map((track) => {
    const cycles = [];
    for (const [cycle, record] of plan.cycles.entries()) {
      if (record.track === track)
        cycles.push({ cycle, interval: record.interval });
    }
    cycles.sort((left, right) => {
      const leftKey = dateTimeSortKey(left.interval.startTime);
      const rightKey = dateTimeSortKey(right.interval.startTime);
      if (leftKey < rightKey) return -1;
      if (leftKey > rightKey) return 1;
      if (left.cycle < right.cycle) return -1;
      if (left.cycle > right.cycle) return 1;
      return 0;
    });
    return { track, cycles };
  });
}

function encodeScheduleList(schedule) {
  return [...schedule.entries()]
    .map(([goal, cycle]) => ({ goal, cycle }))
    .sort((left, right) => {
      if (left.goal < right.goal) return -1;
      if (left.goal > right.goal) return 1;
      return 0;
    });
}

function encodeDueList(dues) {
  return [...dues.entries()]
    .map(([goal, due]) => ({ goal, due }))
    .sort((left, right) => {
      if (left.goal < right.goal) return -1;
      if (left.goal > right.goal) return 1;
      return 0;
    });
}

function encodeCycleReviewList(reviews) {
  return [...reviews.entries()]
    .map(([cycle, review]) => ({
      cycle,
      outcome: review.outcome,
      remarks: review.remarks.map((remark) => ({
        atMs: remark.atMs,
        text: remark.text,
      })),
      finished: review.finished,
    }))
    .sort((left, right) => {
      if (left.cycle < right.cycle) return -1;
      if (left.cycle > right.cycle) return 1;
      return 0;
    });
}

function encodeGoalOutcomeList(outcomes) {
  return [...outcomes.entries()]
    .map(([goal, outcome]) => ({ goal, outcome }))
    .sort((left, right) => {
      if (left.goal < right.goal) return -1;
      if (left.goal > right.goal) return 1;
      return 0;
    });
}

function isInterval(value) {
  return (
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    isDateTime(value.startTime) &&
    isDateTime(value.endTime)
  );
}

function isDateTime(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value))
    return false;
  const keys = Object.keys(value);
  if (keys.length !== 1) return false;
  if (Object.hasOwn(value, "fixed")) {
    const fixed = value.fixed;
    return (
      fixed !== null &&
      typeof fixed === "object" &&
      !Array.isArray(fixed) &&
      typeof fixed.instant === "string" &&
      typeof fixed.timeZone === "string" &&
      Object.keys(fixed).length === 2
    );
  }
  if (Object.hasOwn(value, "wall")) {
    const wall = value.wall;
    return (
      wall !== null &&
      typeof wall === "object" &&
      !Array.isArray(wall) &&
      typeof wall.local === "string" &&
      typeof wall.timeZone === "string" &&
      Object.keys(wall).length === 2
    );
  }
  return false;
}

function dateTimeSortKey(value) {
  if (Object.hasOwn(value, "fixed")) return `fixed:${value.fixed.instant}`;
  return `wall:${value.wall.local}`;
}

function applyDependencyCommand(planUri, plan, fields) {
  const edge = fields.edge;
  if (
    edge === null ||
    typeof edge !== "object" ||
    Array.isArray(edge) ||
    typeof edge.blocker !== "string" ||
    typeof edge.blocked !== "string"
  ) {
    return { kind: "malformed", message: fields.command };
  }
  const blocker = edge.blocker;
  const blocked = edge.blocked;
  if (!goalOnPlan(planUri, blocker) || !goalOnPlan(planUri, blocked)) {
    return { kind: "malformed", message: fields.command };
  }
  if (fields.command === "removeDependencyEdge") {
    deleteEdge(plan, blocker, blocked);
    return { kind: "applied" };
  }
  if (!plan.goals.has(blocker))
    return { kind: "refused", rejected: { goalNotFound: blocker } };
  if (!plan.goals.has(blocked))
    return { kind: "refused", rejected: { goalNotFound: blocked } };
  const witness = cycleWitness(blocker, blocked, plan.blocks);
  if (witness !== null)
    return { kind: "refused", rejected: { dependencyCycle: witness } };
  const blockedSet = plan.blocks.get(blocker) ?? new Set();
  blockedSet.add(blocked);
  plan.blocks.set(blocker, blockedSet);
  return { kind: "applied" };
}

function applyParentCommand(planUri, plan, fields) {
  if (fields.command === "unsetParent") {
    const goal = fields.goal;
    if (typeof goal !== "string" || !goalOnPlan(planUri, goal))
      return { kind: "malformed", message: "unsetParent" };
    plan.parents.delete(goal);
    return { kind: "applied" };
  }
  const child = fields.child;
  const parent = fields.parent;
  if (
    typeof child !== "string" ||
    typeof parent !== "string" ||
    !goalOnPlan(planUri, child) ||
    !goalOnPlan(planUri, parent)
  ) {
    return { kind: "malformed", message: "setParent" };
  }
  if (!plan.goals.has(child))
    return { kind: "refused", rejected: { goalNotFound: child } };
  if (!plan.goals.has(parent))
    return { kind: "refused", rejected: { goalNotFound: parent } };
  const witness = cycleWitness(child, parent, plan.blocks);
  if (witness !== null)
    return { kind: "refused", rejected: { dependencyCycle: witness } };
  const blockedSet = plan.blocks.get(child) ?? new Set();
  blockedSet.add(parent);
  plan.blocks.set(child, blockedSet);
  plan.parents.set(child, parent);
  return { kind: "applied" };
}

function goalOnPlan(planUri, goal) {
  return typeof goal === "string" && goal.startsWith(`${planUri}/goal/`);
}

function deleteEdge(plan, blocker, blocked) {
  const blockedSet = plan.blocks.get(blocker);
  if (blockedSet === undefined) return;
  blockedSet.delete(blocked);
  if (blockedSet.size === 0) plan.blocks.delete(blocker);
  if (plan.parents.get(blocker) === blocked) plan.parents.delete(blocker);
}

function deleteEdgesTouching(plan, goal) {
  const blockers = [...plan.blocks.keys()];
  for (const blocker of blockers) {
    deleteEdge(plan, blocker, goal);
  }
  plan.blocks.delete(goal);
}

function deleteParentsTouching(plan, goal) {
  plan.parents.delete(goal);
  for (const [child, parent] of [...plan.parents.entries()]) {
    if (parent === goal) plan.parents.delete(child);
  }
}

function encodeParentList(parents) {
  const links = [];
  const children = [...parents.keys()].sort();
  for (const child of children) {
    const parent = parents.get(child);
    if (typeof parent !== "string") continue;
    links.push({ child, parent });
  }
  return links;
}

function encodeBlockList(blocks) {
  const edges = [];
  const blockers = [...blocks.keys()].sort();
  for (const blocker of blockers) {
    const blockedSet = blocks.get(blocker);
    if (blockedSet === undefined) continue;
    const blockedIds = [...blockedSet].sort();
    for (const blocked of blockedIds) edges.push({ blocker, blocked });
  }
  return edges;
}

function cycleWitness(blocker, blocked, blocks) {
  if (blocker === blocked) return [{ blocker, blocked }];
  const path = findPath(blocked, blocker, blocks);
  if (path === null) return null;
  const edges = [];
  for (let index = 0; index < path.length - 1; index += 1) {
    const from = path[index];
    const to = path[index + 1];
    if (typeof from !== "string" || typeof to !== "string") return null;
    edges.push({ blocker: from, blocked: to });
  }
  edges.push({ blocker, blocked });
  return edges;
}

function findPath(start, target, blocks) {
  if (start === target) return [start];
  const visited = new Set();
  const queue = [{ node: start, path: [start] }];
  while (queue.length > 0) {
    const current = queue.shift();
    if (current === undefined || visited.has(current.node)) continue;
    visited.add(current.node);
    const nexts = [...(blocks.get(current.node) ?? [])].sort();
    if (nexts.includes(target)) return [...current.path, target];
    for (const next of nexts) {
      if (!visited.has(next))
        queue.push({ node: next, path: [...current.path, next] });
    }
  }
  return null;
}

function locatePlan(username, planUri) {
  if (typeof planUri !== "string") return { kind: "malformed" };
  const account = state.accounts.get(username);
  if (account === undefined) return { kind: "missing" };
  const plan = account.plans.get(planUri);
  if (plan === undefined) return { kind: "missing" };
  return { kind: "ok", plan };
}

function readBody(requested, current, result) {
  if (requested !== null && requested === current)
    return { unmodified: null, version: current };
  return { result, version: current };
}

function requestedVersion(fields) {
  if (!Object.hasOwn(fields, "version")) return { ok: true, version: null };
  if (!Number.isInteger(fields.version) || fields.version < 0)
    return { ok: false };
  return { ok: true, version: fields.version };
}

function parsePlanUri(uri) {
  const match =
    /^whorlytail:\/\/((?:[A-Za-z0-9._~-]|%[0-9A-F]{2})+)@([a-z0-9.-]+)\/plan\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/.exec(
      uri,
    );
  if (match === null) return null;
  let user;
  try {
    user = decodeURIComponent(match[1]);
  } catch {
    return null;
  }
  const encoded = encodeURIComponent(user).replace(
    /[!'()*]/g,
    (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  if (
    encoded !== match[1] ||
    !new RegExp(accountRules.username.pattern, "u").test(user)
  ) {
    return null;
  }
  return { user, server: match[2], plan: match[3] };
}

function isState(value) {
  return (
    value === "needsAction" ||
    value === "inProgress" ||
    value === "completed" ||
    value === "cancelled"
  );
}

function checkedKey(value) {
  if (typeof value !== "string") return null;
  if (value.length === 0 || value.length > 128) return null;
  return value;
}

function versionOf(value) {
  if (!Number.isInteger(value) || value < 0) return null;
  return value;
}

function requestKind(body) {
  if (body === null || typeof body !== "object" || Array.isArray(body))
    return null;
  const keys = Object.keys(body);
  if (keys.length !== 1) return null;
  const name = keys[0];
  const fields = body[name];
  if (
    name === undefined ||
    fields === null ||
    typeof fields !== "object" ||
    Array.isArray(fields)
  )
    return null;
  return { name, fields };
}

function needsOrigin(req, kind) {
  if (readCookie(req.headers.cookie) !== null) return true;
  return kind.name === "account" && kind.fields.deliverSessionAs === "cookie";
}

function sessionUser(req) {
  const token = readCookie(req.headers.cookie);
  if (token === null) return null;
  const username = state.sessions.get(token);
  if (username === undefined) return null;
  return username;
}

function startSession(username) {
  const token = randomBytes(32).toString("base64url");
  state.sessions.set(token, username);
  return token;
}

function readCookie(header) {
  if (typeof header !== "string" || header.length === 0) return null;
  const found = [];
  for (const part of header.split(";")) {
    const piece = part.trim();
    const eq = piece.indexOf("=");
    if (eq === -1) continue;
    if (piece.slice(0, eq) === "__Host-session")
      found.push(piece.slice(eq + 1));
  }
  if (found.length !== 1) return null;
  const token = found[0];
  if (token === undefined || token.length === 0) return null;
  return token;
}

function sessionCookie(token, maxAge) {
  const parts = [
    `__Host-session=${token}`,
    "Path=/",
    "HttpOnly",
    "Secure",
    "SameSite=Strict",
    `Max-Age=${String(maxAge)}`,
  ];
  if (maxAge === 0) parts.push("Expires=Thu, 01 Jan 1970 00:00:00 GMT");
  return parts.join("; ");
}

function jsonContentType(header) {
  if (typeof header !== "string") return false;
  const media = header.split(";")[0];
  if (media === undefined) return false;
  return media.trim().toLowerCase() === "application/json";
}

function faultStatus(fault) {
  if (fault === "sessionExpired") return 401;
  if (fault === "originNotAllowed") return 403;
  if (fault === "rateLimited") return 429;
  return 503;
}

function faultHeaders(fault) {
  if (fault === "rateLimited") return { "retry-after": "12" };
  if (fault === "serverBusy") return { "retry-after": "1" };
  return {};
}

async function jsonBody(req, res) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBody) {
      sendJson(res, 413, { error: { payloadTooLarge: { maxBytes: maxBody } } }, {});
      return null;
    }
    chunks.push(chunk);
  }
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (
      parsed === null ||
      typeof parsed !== "object" ||
      Array.isArray(parsed)
    ) {
      sendJson(res, 400, { error: { malformedRequest: "expected an object" } }, {});
      return null;
    }
    return parsed;
  } catch {
    sendJson(res, 400, { error: { malformedRequest: "malformed request" } }, {});
    return null;
  }
}

function delay(ms) {
  if (ms === 0) return Promise.resolve();
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function readConfigOverride() {
  const inline = process.env.CONFIG_JSON;
  if (typeof inline === "string" && inline.length > 0) return inline;
  const file = process.env.CONFIG_FILE;
  if (typeof file === "string" && file.length > 0)
    return readFileSync(file, "utf8");
  return null;
}

