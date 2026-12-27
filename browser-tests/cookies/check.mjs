// node check.mjs [chromium] [firefox] [webkit]
// Three pages in one browser profile, against the API on api.example.com:
//   site      https://app.example.com       the allowed origin, same-site with the API
//   sibling   https://sibling.example.com   another host of the same site, not the allowed origin
//   foreign   https://foreign.example.org   another site altogether
// com and org are public suffixes, so the Public Suffix List makes example.com one site and
// example.org another. A name under an unlisted suffix such as .localhost is not judged the
// same way by every engine. The names resolve to this machine: through /etc/hosts for WebKit,
// which has no override of its own.
import assert from 'node:assert/strict';
import { chromium, firefox, webkit } from 'playwright';
import { SITE_ORIGIN, received, start } from './server.mjs';

const API = 'https://api.example.com:9443';
const PAGES = { site: SITE_ORIGIN, sibling: 'https://sibling.example.com:9444', foreign: 'https://foreign.example.org:9444' };
const HOSTS = ['app.example.com', 'api.example.com', 'sibling.example.com', 'foreign.example.org'];
const launchOptions = {
  chromium: { args: [`--host-resolver-rules=${HOSTS.map((host) => `MAP ${host} 127.0.0.1`).join(', ')}`] },
  firefox: { firefoxUserPrefs: { 'network.dns.localDomains': HOSTS.join(',') } },
  webkit: {},
};
const engines = { chromium, firefox, webkit };
const requested = process.argv.slice(2);
const names = requested.length > 0 ? requested : Object.keys(engines);

const json = { 'Content-Type': 'application/json' };

// The POSTs the API received while the action ran (a browser that shows the answer to a form post also asks for an icon)
async function observe(page, action) {
  const before = received.length;
  await action();
  await page.waitForTimeout(500);
  return received.slice(before).filter(({ method }) => method === 'POST');
}

const call = (page, path, init) =>
  page.evaluate(
    async ([url, options]) => {
      try {
        const response = await fetch(url, options);
        return { status: response.status, body: await response.json() };
      } catch (error) {
        return { failed: String(error) };
      }
    },
    [API + path, init],
  );

const submitForm = (page, probe) =>
  page.evaluate(
    ([url]) => {
      const form = document.createElement('form');
      form.method = 'POST';
      form.action = url;
      form.enctype = 'text/plain';
      const field = document.createElement('input');
      field.name = '{"a":"';
      field.value = '"}';
      form.appendChild(field);
      document.body.appendChild(form);
      form.submit();
    },
    [`${API}/whoami?probe=${probe}`],
  );

async function check(name) {
  const browser = await engines[name].launch(launchOptions[name]);
  console.log(`\n== ${name} ${browser.version()}`);
  const context = await browser.newContext({ ignoreHTTPSErrors: true });
  const page = await context.newPage();
  const open = (which) => page.goto(`${PAGES[which]}/`);
  const step = (what) => console.log(`  ok  ${what}`);

  // The site logs in with credentials included and is allowed to read the answer
  await open('site');
  const login = await call(page, '/login', { method: 'POST', credentials: 'include', headers: json, body: '{}' });
  assert.deepEqual(login, { status: 200, body: { accepted: null } });
  step('login from the site: cookie set, answer readable');
  assert.equal(await page.evaluate(() => document.cookie), '');
  step('the HttpOnly cookie is not visible to script');

  // and then the cookie comes with its requests
  const withCookie = await call(page, '/whoami', { method: 'POST', credentials: 'include', headers: json, body: '{}' });
  assert.deepEqual(withCookie, { status: 200, body: { user: 'ada' } });
  step('fetch with credentials: include sends the cookie');
  const without = await call(page, '/whoami', { method: 'POST', headers: json, body: '{}' });
  assert.deepEqual(without, { status: 401, body: { error: 'unauthorized' } });
  step('fetch without credentials: include does not send it');

  // Pull request previews share the API host, and a session of one is not sent to another
  const cookiesAt = async (path) => (await call(page, path, { method: 'POST', credentials: 'include', headers: json, body: '{}' })).body;
  await cookiesAt('/r/pr-1/loginWithHostPrefix');
  await cookiesAt('/r/pr-1/login');
  assert.deepEqual(await cookiesAt('/r/pr-1/cookies'), ['__Host-session', '__Secure-whorlytail-pr-session']);
  assert.deepEqual(await cookiesAt('/r/pr-2/cookies'), ['__Host-session']);
  assert.deepEqual(await cookiesAt('/r/pr-12/cookies'), ['__Host-session']);
  assert.deepEqual(await call(page, '/whoami', { method: 'POST', credentials: 'include', headers: json, body: '{}' }), withCookie);
  step('a __Secure- cookie with a pull request path goes to that pull request only, and __Host- with a path is refused');

  // The browser holds the server to the CORS rules for credentials
  for (const mode of ['wildcard', 'noCredentials']) {
    const refused = await call(page, `/whoami?cors=${mode}`, { method: 'POST', credentials: 'include', headers: json, body: '{}' });
    assert.ok(refused.failed, `CORS mode ${mode} must be refused, got ${JSON.stringify(refused)}`);
  }
  step('Access-Control-Allow-Origin: * with credentials, and a missing Allow-Credentials, are refused');

  // From the site itself, a form post is not JSON
  const formFromSite = await observe(page, () => submitForm(page, 'site-form'));
  assert.deepEqual(formFromSite.map(({ cookieSent, status }) => ({ cookieSent, status })), [{ cookieSent: true, status: 415 }]);
  step('a form post from the site carries the cookie and is refused as not JSON (415)');

  // Another host of the same site: SameSite does not keep the cookie off, the Origin check does
  await open('sibling');
  const fromSibling = await observe(page, () => submitForm(page, 'sibling-form'));
  assert.deepEqual(fromSibling.map(({ origin, cookieSent, status }) => ({ origin, cookieSent, status })), [{ origin: PAGES.sibling, cookieSent: true, status: 403 }]);
  await open('sibling');
  const loginFromSibling = await observe(page, () => call(page, '/login', { method: 'POST', credentials: 'include', headers: json, body: '{}' }));
  assert.ok(loginFromSibling.every(({ status }) => status === 403), `login from a sibling host: ${JSON.stringify(loginFromSibling)}`);
  step('from a sibling host the cookie is sent (same site) and the Origin check refuses it (403), login included');

  // Another site: SameSite=Strict keeps the cookie off every kind of request
  await open('foreign');
  const fromForeign = await observe(page, () => submitForm(page, 'foreign-form'));
  assert.deepEqual(fromForeign.map(({ cookieSent, status }) => ({ cookieSent, status })), [{ cookieSent: false, status: 401 }]);
  await open('foreign');
  const fetched = await observe(page, () =>
    page.evaluate((url) => fetch(url, { method: 'POST', mode: 'no-cors', credentials: 'include', headers: { 'Content-Type': 'text/plain' }, body: '{}' }).catch(() => {}), `${API}/whoami?probe=foreign-fetch`),
  );
  assert.ok(fetched.length === 1 && fetched[0].cookieSent === false, `foreign fetch: ${JSON.stringify(fetched)}`);
  step('from another site no request carries the cookie');

  await browser.close();
}

const stop = start();
let failed = false;
for (const name of names) {
  try {
    await check(name);
  } catch (error) {
    failed = true;
    console.error(`\nFAILED in ${name}:`, error);
    console.error('API log:', received.slice(-8));
  }
}
stop();
process.exit(failed ? 1 : 0);
