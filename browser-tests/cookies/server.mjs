// A stand-in for the API and the site, with the cookie contract of docs/design/cookie-sessions.md:
//   - the API sets __Host-session (Secure; HttpOnly; SameSite=Strict; Path=/) at /login
//   - CORS allows exactly one origin, with credentials
//   - a request that uses the cookie, and a login, must come from exactly that origin (403 otherwise)
//   - JSON is required (415 otherwise)
// Under /r/pr-<number>/ a login sets a __Secure- cookie for that path only, and /cookies names the
// cookies that arrived. This shows what browsers do with such a cookie. It does not test the preview
// proxy, which sets one: deploy/preview/pr/check-live.sh does that with the real caddy.json.
// Every request the API receives is recorded, so that the check can see what a browser really sent.
import https from 'node:https';
import fs from 'node:fs';

export const SITE_ORIGIN = 'https://app.example.com:9444';
export const COOKIE = '__Host-session=token123; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age=3600';

const ATTRIBUTES = 'Secure; HttpOnly; SameSite=Strict; Max-Age=3600';
const PULL_REQUEST_COOKIES = {
  login: (path) => `__Secure-whorlytail-pr-session=token123; Path=${path}; ${ATTRIBUTES}`,
  loginWithHostPrefix: (path) => `__Host-refused=token123; Path=${path}; ${ATTRIBUTES}`,
};

// What the API received and answered, oldest first
export const received = [];

function api(request, response) {
  const origin = request.headers.origin;
  const url = new URL(request.url, 'https://api.example.com:9443');
  const corsMode = url.searchParams.get('cors') ?? 'exact';
  const cors = {};
  if (origin === SITE_ORIGIN) {
    // Modes other than "exact" are wrong on purpose, to see the browser refuse them
    cors['Access-Control-Allow-Origin'] = corsMode === 'wildcard' ? '*' : origin;
    if (corsMode !== 'noCredentials') cors['Access-Control-Allow-Credentials'] = 'true';
    cors.Vary = 'Origin';
  }
  if (request.method === 'OPTIONS') {
    response.writeHead(204, { ...cors, 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '60' });
    response.end();
    return;
  }
  request.resume();
  const [, pullRequestPath, action] = url.pathname.match(/^(\/r\/pr-\d+\/)(\w+)$/) ?? [];
  if (pullRequestPath !== undefined) {
    const setCookie = PULL_REQUEST_COOKIES[action];
    const names = (request.headers.cookie ?? '').split('; ').filter((pair) => pair !== '').map((pair) => pair.split('=')[0]);
    response.writeHead(200, { ...cors, 'Content-Type': 'application/json', ...(setCookie === undefined ? {} : { 'Set-Cookie': setCookie(pullRequestPath) }) });
    response.end(JSON.stringify(names.sort()));
    return;
  }
  request.on('end', () => {
    const cookieSent = (request.headers.cookie ?? '').includes('__Host-session=token123');
    const headers = { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };
    let status;
    let body;
    if (url.pathname === '/login') {
      if (origin !== SITE_ORIGIN) {
        status = 403;
        body = { error: 'originNotAllowed' };
      } else {
        status = 200;
        headers['Set-Cookie'] = COOKIE;
        body = { accepted: null };
      }
    } else if (!cookieSent) {
      status = 401;
      body = { error: 'unauthorized' };
    } else if (origin !== SITE_ORIGIN) {
      status = 403;
      body = { error: 'originNotAllowed' };
    } else if (!(request.headers['content-type'] ?? '').startsWith('application/json')) {
      status = 415;
      body = { error: 'unsupportedMediaType' };
    } else {
      status = 200;
      body = { user: 'ada' };
    }
    received.push({ path: url.pathname, probe: url.searchParams.get('probe'), method: request.method, origin: origin ?? null, contentType: request.headers['content-type'] ?? null, cookieSent, status });
    response.writeHead(status, headers);
    response.end(JSON.stringify(body));
  });
}

function site(_request, response) {
  response.writeHead(200, { 'Content-Type': 'text/html' });
  response.end('<!doctype html><title>page</title><body>page</body>');
}

export function start() {
  const options = { key: fs.readFileSync('key.pem'), cert: fs.readFileSync('cert.pem') };
  const servers = [https.createServer(options, api).listen(9443), https.createServer(options, site).listen(9444)];
  return () => servers.forEach((server) => server.close());
}
