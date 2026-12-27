/** Shared HTTPS harness response helpers for stub and integration-front. */

import { existsSync, readFileSync } from "node:fs";
import { extname, join, normalize, resolve, sep } from "node:path";

export function contentType(extension) {
  if (extension === ".html") return "text/html; charset=utf-8";
  if (extension === ".js") return "text/javascript; charset=utf-8";
  if (extension === ".css") return "text/css; charset=utf-8";
  if (extension === ".json") return "application/json; charset=utf-8";
  if (extension === ".svg") return "image/svg+xml";
  if (extension === ".png") return "image/png";
  if (extension === ".woff2") return "font/woff2";
  if (extension === ".ttf") return "font/ttf";
  if (extension === ".ico") return "image/x-icon";
  return "application/octet-stream";
}

/** Serve files under `basePath` from `staticRoot`. A bare base gains its slash. */
export function serveAppStatic(
  res,
  requestPath,
  basePath,
  staticRoot,
  spaFallback,
) {
  if (typeof staticRoot !== "string" || staticRoot.length === 0) {
    sendJson(res, 404, { error: { notFound: requestPath } }, {});
    return;
  }
  if (requestPath === basePath) {
    res.writeHead(302, { location: `${basePath}/`, "cache-control": "no-store" });
    res.end();
    return;
  }
  let relative = requestPath.slice(basePath.length + 1);
  if (relative.length === 0) relative = "index.html";
  const resolvedRoot = resolve(staticRoot);
  const candidate = resolve(join(resolvedRoot, normalize(relative)));
  if (
    candidate !== resolvedRoot &&
    !candidate.startsWith(resolvedRoot + sep)
  ) {
    sendJson(res, 404, { error: { notFound: requestPath } }, {});
    return;
  }
  const filePath =
    existsSync(candidate)
      ? candidate
      : spaFallback
        ? join(resolvedRoot, "index.html")
        : null;
  if (filePath === null || !existsSync(filePath)) {
    sendJson(res, 404, { error: { notFound: requestPath } }, {});
    return;
  }
  const type = contentType(extname(filePath));
  sendText(res, 200, type, readFileSync(filePath), {});
}

export function sendJson(res, status, body, headers) {
  sendText(
    res,
    status,
    "application/json; charset=utf-8",
    JSON.stringify(body),
    headers,
  );
}

export function sendText(res, status, type, body, headers) {
  const payload = typeof body === "string" ? Buffer.from(body, "utf8") : body;
  res.writeHead(status, {
    "content-type": type,
    "cache-control": "no-store",
    "content-length": payload.length,
    ...headers,
  });
  res.end(payload);
}

export function requiredEnv(name) {
  const value = process.env[name];
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`${name} is required`);
  }
  return value;
}

export function readPortEnv(name) {
  const raw = requiredEnv(name);
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1 || value > 65535) {
    throw new Error(`${name} must be an integer port`);
  }
  return value;
}
