import { spawn } from "node:child_process";
import { request as httpRequest } from "node:http";
import { createServer as createHttpsServer } from "node:https";
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { extname, join, normalize, resolve, sep } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import {
  contentType,
  readPortEnv,
  requiredEnv,
  sendJson,
  sendText,
} from "./http-respond.mjs";

const APP_ORIGIN_PLACEHOLDER = "__APP_ORIGIN__";

const port = readPortEnv("PORT");
const backendPort = readPortEnv("BACKEND_PORT");
const allowedOrigin = requiredEnv("ALLOWED_ORIGIN");
const serverName = requiredEnv("SERVER_NAME");
const cert = readFileSync(requiredEnv("CERT"));
const key = readFileSync(requiredEnv("KEY"));
const staticDir = requiredEnv("STATIC_DIR");
const serverBin = requiredEnv("WHORLYTAIL_SERVER");
const configTemplate = requiredEnv("WHORLYTAIL_CONFIG_TEMPLATE");
const dataDir = mkdtempSync(join(tmpdir(), "whorlytail-integration-"));
const configJson = JSON.stringify({
  apiOrigin: "",
  serverName,
});

const accountsDbPath = join(dataDir, "accounts.sqlite");
const tenantsDir = join(dataDir, "tenants");
const configPath = join(dataDir, "config.yaml");
const mailCapturePath = join(dataDir, "mail.capture");

let backend = null;
let invite = null;
let requestLog = [];
let resetGate = Promise.resolve();

writeIntegrationConfig();

const front = createHttpsServer({ cert, key }, (req, res) => {
  const path = new URL(req.url ?? "/", "https://127.0.0.1").pathname;
  handle(req, res, path).catch((error) => {
    console.error(error);
    if (!res.headersSent) sendJson(res, 500, { error: { internal: {} } }, {});
  });
});

await bootBackend();
front.listen(port, "127.0.0.1", () => {
  console.log(
    `whorlytail integration front https://127.0.0.1:${String(port)} → http://127.0.0.1:${String(backendPort)} invite: ${invite ?? "(none)"} data: ${dataDir}`,
  );
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    void shutdown(0);
  });
}

async function handle(req, res, path) {
  if (req.method === "GET" && path === "/__test/health") {
    sendJson(res, 200, { ok: true, invite }, {});
    return;
  }
  if (req.method === "POST" && path === "/__test/reset") {
    const result = await enqueueReset();
    sendJson(res, 200, result, {});
    return;
  }
  if (req.method === "GET" && path === "/__test/mail") {
    sendJson(res, 200, parseMail(readMailCapture()), {});
    return;
  }
  if (req.method === "POST" && path === "/__test/clear-log") {
    requestLog = [];
    sendJson(res, 200, { cleared: true }, {});
    return;
  }
  if (req.method === "GET" && path === "/__test/log") {
    sendJson(res, 200, requestLog, {});
    return;
  }
  if (path === "/app/config.json") {
    sendText(res, 200, "application/json; charset=utf-8", configJson, {});
    return;
  }
  if (req.method === "GET" && (path === "/app" || path.startsWith("/app/"))) {
    serveStatic(res, path);
    return;
  }
  if (req.method === "POST" && (path === "/rpc" || path === "/query")) {
    await proxyToBackend(req, res, path);
    return;
  }
  if (req.method === "OPTIONS" && (path === "/rpc" || path === "/query")) {
    await proxyToBackend(req, res, path);
    return;
  }
  sendJson(res, 404, { error: { notFound: path } }, {});
}

function enqueueReset() {
  const next = resetGate.then(runReset, runReset);
  resetGate = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

async function runReset() {
  await stopBackend();
  rmSync(accountsDbPath, { force: true });
  rmSync(`${accountsDbPath}-wal`, { force: true });
  rmSync(`${accountsDbPath}-shm`, { force: true });
  rmSync(tenantsDir, { recursive: true, force: true });
  mkdirSync(tenantsDir, { recursive: true });
  writeFileSync(mailCapturePath, "", "utf8");
  requestLog = [];
  await bootBackend();
  return { invite };
}

async function bootBackend() {
  writeIntegrationConfig();
  mkdirSync(tenantsDir, { recursive: true });
  invite = await issueInvite();
  const child = spawn(serverBin, ["serve"], {
    env: backendEnv(),
    stdio: ["ignore", "pipe", "pipe"],
  });
  backend = child;
  child.stdout.on("data", (chunk) => {
    process.stdout.write(chunk);
  });
  child.stderr.on("data", (chunk) => {
    process.stderr.write(chunk);
  });
  child.on("exit", (code, signal) => {
    if (backend === child) backend = null;
    if (signal !== null) {
      console.error(`whorlytail-server exited on ${signal}`);
      return;
    }
    if (code !== 0 && code !== null) {
      console.error(`whorlytail-server exited with ${String(code)}`);
    }
  });
  await waitForBackend();
}

async function stopBackend() {
  const child = backend;
  backend = null;
  if (child === null) return;
  if (child.exitCode !== null) return;
  await new Promise((resolveExit) => {
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
    }, 5_000);
    child.once("exit", () => {
      clearTimeout(timer);
      resolveExit();
    });
    child.kill("SIGTERM");
  });
}

async function shutdown(code) {
  try {
    await stopBackend();
  } finally {
    rmSync(dataDir, { recursive: true, force: true });
    front.close(() => process.exit(code));
  }
}

function backendEnv() {
  return {
    ...process.env,
    WHORLYTAIL_PORT: String(backendPort),
    WHORLYTAIL_ACCOUNTS_DB: accountsDbPath,
    WHORLYTAIL_TENANTS_DIR: tenantsDir,
    WHORLYTAIL_SERVER_NAME: serverName,
    WHORLYTAIL_ALLOWED_ORIGIN: allowedOrigin,
    WHORLYTAIL_CONFIG: configPath,
    WHORLYTAIL_MAIL_CAPTURE: mailCapturePath,
  };
}

function writeIntegrationConfig() {
  mkdirSync(dataDir, { recursive: true });
  const template = readFileSync(configTemplate, "utf8");
  if (!template.includes(APP_ORIGIN_PLACEHOLDER)) {
    throw new Error(
      `config template must contain ${APP_ORIGIN_PLACEHOLDER}`,
    );
  }
  const rendered = template.replaceAll(APP_ORIGIN_PLACEHOLDER, allowedOrigin);
  writeFileSync(configPath, rendered, "utf8");
}

async function waitForBackend() {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    if (backend === null || backend.exitCode !== null) {
      throw new Error("whorlytail-server exited before it accepted connections");
    }
    try {
      await new Promise((resolveReady, rejectReady) => {
        const req = httpRequest(
          {
            host: "127.0.0.1",
            port: backendPort,
            path: "/rpc",
            method: "OPTIONS",
            timeout: 500,
          },
          (res) => {
            res.resume();
            resolveReady();
          },
        );
        req.on("error", rejectReady);
        req.on("timeout", () => {
          req.destroy();
          rejectReady(new Error("timeout"));
        });
        req.end();
      });
      return;
    } catch {
      await delay(100);
    }
  }
  throw new Error("whorlytail-server did not become ready");
}

function issueInvite() {
  return new Promise((resolveInvite, rejectInvite) => {
    const child = spawn(serverBin, ["issue-invite"], {
      env: backendEnv(),
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString("utf8");
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString("utf8");
      process.stderr.write(chunk);
    });
    child.on("error", rejectInvite);
    child.on("exit", (code) => {
      if (code !== 0) {
        rejectInvite(
          new Error(
            `issue-invite failed (${String(code)}): ${stderr.trim() || stdout.trim()}`,
          ),
        );
        return;
      }
      const codeText = stdout.trim();
      if (codeText.length === 0) {
        rejectInvite(new Error("issue-invite printed no invite code"));
        return;
      }
      resolveInvite(codeText);
    });
  });
}

async function readRequestBody(req) {
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function emptyLogEntry(path, arrivedMs) {
  return {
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
}

function annotateLogEntry(entry, bodyBuf) {
  if (bodyBuf.length === 0) return;
  let parsed;
  try {
    parsed = JSON.parse(bodyBuf.toString("utf8"));
  } catch {
    return;
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    return;
  }
  const kind = requestKind(parsed);
  if (kind === null) return;
  entry.command =
    typeof kind.fields.command === "string"
      ? kind.fields.command
      : kind.name === "logOut"
        ? "logOut"
        : null;
  entry.query =
    typeof kind.fields.query === "string" ? kind.fields.query : null;
  if (typeof kind.fields.version === "number") {
    entry.requestVersion = kind.fields.version;
  }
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
}

function requestKind(body) {
  const keys = Object.keys(body);
  if (keys.length !== 1) return null;
  const name = keys[0];
  if (name === undefined) return null;
  const fields = body[name];
  if (fields === null || typeof fields !== "object" || Array.isArray(fields)) {
    return null;
  }
  return { name, fields };
}

function finishLogEntry(entry, status, responseBuf) {
  entry.finishedMs = Date.now();
  entry.status = status;
  if (responseBuf.length === 0) {
    entry.responseHasResult = false;
    return;
  }
  try {
    const parsed = JSON.parse(responseBuf.toString("utf8"));
    entry.responseHasResult =
      parsed !== null &&
      typeof parsed === "object" &&
      !Array.isArray(parsed) &&
      Object.hasOwn(parsed, "result");
    entry.responseVersion =
      parsed !== null &&
      typeof parsed === "object" &&
      !Array.isArray(parsed) &&
      Number.isInteger(parsed.version)
        ? parsed.version
        : null;
  } catch {
    entry.responseHasResult = false;
  }
}

function proxyToBackend(req, res, path) {
  const arrivedMs = Date.now();
  const forwardPath = req.url ?? path;
  const entry = emptyLogEntry(path, arrivedMs);
  requestLog.push(entry);

  return readRequestBody(req).then((bodyBuf) => {
    annotateLogEntry(entry, bodyBuf);
    return new Promise((resolveProxy) => {
      const headers = {
        ...req.headers,
        host: `127.0.0.1:${String(backendPort)}`,
        "content-length": String(bodyBuf.length),
      };
      delete headers["transfer-encoding"];
      const upstream = httpRequest(
        {
          host: "127.0.0.1",
          port: backendPort,
          path: forwardPath,
          method: req.method,
          headers,
        },
        (upstreamRes) => {
          const responseChunks = [];
          upstreamRes.on("data", (chunk) => {
            responseChunks.push(chunk);
          });
          upstreamRes.on("end", () => {
            const responseBuf = Buffer.concat(responseChunks);
            const status = upstreamRes.statusCode ?? 502;
            finishLogEntry(entry, status, responseBuf);
            if (!res.headersSent) {
              res.writeHead(status, upstreamRes.headers);
            }
            res.end(responseBuf);
            resolveProxy();
          });
        },
      );
      const abortUpstream = () => {
        upstream.destroy();
      };
      req.on("aborted", abortUpstream);
      res.on("close", () => {
        if (!res.writableFinished) abortUpstream();
      });
      upstream.on("error", (error) => {
        console.error(error);
        finishLogEntry(entry, 502, Buffer.alloc(0));
        if (!res.headersSent) {
          sendJson(res, 502, { error: { internal: {} } }, {});
        }
        resolveProxy();
      });
      upstream.end(bodyBuf);
    });
  });
}

function readMailCapture() {
  if (!existsSync(mailCapturePath)) return "";
  return readFileSync(mailCapturePath, "utf8");
}

function parseMail(captureText) {
  const messages = [];
  const header =
    /^whorlytail-server: mail to ([^:]+): (Confirm your Whorlytail email|Reset your Whorlytail password)\s*$/;
  const lines = captureText.split(/\r?\n/);
  for (let index = 0; index < lines.length; index += 1) {
    const match = header.exec(lines[index] ?? "");
    if (match === null) continue;
    const to = match[1];
    const subject = match[2];
    const kind =
      subject === "Confirm your Whorlytail email"
        ? "verifyEmail"
        : "passwordReset";
    let token = null;
    for (let look = index + 1; look < lines.length; look += 1) {
      const line = lines[look] ?? "";
      if (header.test(line) || line === "----") break;
      const verify = line.match(/\/app\/\?verify=([A-Za-z0-9_-]+)/);
      if (verify !== null) {
        token = verify[1];
        break;
      }
      const reset = line.match(/\/app\/\?reset=([A-Za-z0-9_-]+)/);
      if (reset !== null) {
        token = reset[1];
        break;
      }
    }
    if (token !== null) {
      messages.push({ kind, to, subject, token });
    }
  }
  return messages;
}

function serveStatic(res, path) {
  const relative =
    path === "/app" || path === "/app/"
      ? "index.html"
      : path.slice("/app/".length);
  const resolvedRoot = resolve(staticDir);
  const candidate = resolve(join(resolvedRoot, normalize(relative)));
  if (
    candidate !== resolvedRoot &&
    !candidate.startsWith(resolvedRoot + sep)
  ) {
    sendJson(res, 404, { error: { notFound: path } }, {});
    return;
  }
  const filePath = existsSync(candidate)
    ? candidate
    : join(resolvedRoot, "index.html");
  if (!existsSync(filePath)) {
    sendJson(res, 404, { error: { notFound: path } }, {});
    return;
  }
  const type = contentType(extname(filePath));
  sendText(res, 200, type, readFileSync(filePath), {});
}
