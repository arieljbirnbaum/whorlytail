# Cookie sessions

Browsers keep the session in a cookie that scripts cannot read. Other clients (the Android app, MCP
tools) keep using a bearer token. The session itself, its lifetime and its storage are the same
(see [sessions.md](sessions.md)); only how the token travels differs.

## The cookie

```
Set-Cookie: __Host-session=<token>; Path=/; Max-Age=<absolute lifetime>; HttpOnly; Secure; SameSite=Strict
```

- `__Host-` makes a browser accept the cookie only if it is `Secure`, has `Path=/` and has no
  `Domain`. The cookie belongs to the API's own host (`whorlytail-api.ailurid.app`) and no sibling
  host can set or overwrite it.
- `HttpOnly`: scripts, including injected ones, cannot read the token.
- `SameSite=Strict`: the browser does not send it on requests started by other sites.
- `Max-Age` is the absolute lifetime (30 days). The browser keeps the cookie that long and the server
  decides whether the session is still good, so an expired session still gets the typed
  `sessionExpired` and not a silent "not signed in". A session that has expired is not cleared from the
  browser until the next log-in or log-out replaces or clears the cookie.
- It is set when a session starts: `signUp` and `logIn` (when asked for, below) and `changePassword`
  (the caller's new session). `logOut` with a cookie session answers with the clearing cookie
  (`Max-Age=0`, `Expires` in 1970, the same attributes).

## How a client asks

- `signUp` and `logIn` take a required `deliverSessionAs`: `"cookie"` or `"token"` (nothing else; there is
  no default). With `"cookie"` the answer is `{"accepted": null}` and `Set-Cookie`, and the token is
  never in the response body, so no script sees it. With `"token"` the answer is `{"session": "<token>"}`
  as before and nothing is set.
- Every other request says how it is signed in by what it sends. `changePassword` answers a cookie
  session with a new cookie and a bearer session with the new token in the body.

## What the server accepts

- `Authorization: Bearer <token>` **wins**. If the header is present it is used, and a bad header is
  refused whatever cookies came with it (a good cookie does not rescue it).
- Otherwise the `__Host-session` cookie. A `Cookie` header with the session cookie twice, or with a
  different name (`session`, `__Secure-session`), carries no session.

## CSRF

A cookie is sent by the browser on its own, so a request that relies on it must be known to come from
the site. SameSite=Strict keeps the cookie off cross-site requests, but it is scoped to the registrable
domain (`ailurid.app`), not the origin, so requests from sibling hosts of the zone do carry it
(OWASP CSRF Prevention cheat sheet, *Limitations of SameSite*; checked with real browsers, see
[cookie-verification.md](cookie-verification.md)). The server therefore also does what OWASP lists as
standard:

- **Exact Origin check.** A request that uses the cookie, and a `signUp` or `logIn` that asks for one
  (which is what stops login CSRF), must have an `Origin` header exactly equal to the configured site
  origin (`WHORLYTAIL_ALLOWED_ORIGIN`). A missing header, `null`, another scheme, port, host,
  a trailing slash or a longer host name that merely starts with it are all refused with
  `403 {"error": {"originNotAllowed": {}}}`, before the session is looked at or any limit is spent.
  Browsers always send `Origin` on a POST.
- **`Content-Type: application/json` is required** (415 otherwise; the check was there before). A page
  cannot send that type cross-origin without a preflight, which only the site's origin passes.
- **`__Host-`** stops other hosts of the zone overwriting the cookie.
- Bearer requests need no Origin check: nothing sends an `Authorization` header by itself.

Sibling hosts of `ailurid.app` are accepted as part of the zone's trust, so the Origin check is
the control that does not rely on that.

## CORS

For exactly the allowed origin, every response, including errors, carries
`Access-Control-Allow-Origin: <that origin>` and `Access-Control-Allow-Credentials: true`
(plus `Vary: Origin` and the exposed `Retry-After`). The origin is never `*`. Preflight answers the same
way. No other origin gets either header, and a site cannot read answers it was not allowed.

## Clients

- **Site**: `fetch(url, {method: 'POST', credentials: 'include', headers: {'Content-Type': 'application/json'}, ...})`
  with `deliverSessionAs: "cookie"`, and no token in script. The site today is a static "coming soon" page
  with no script, so there is no client code yet to change.
- **Android, MCP**: `deliverSessionAs: "token"` and `Authorization: Bearer`, unchanged. They send no
  `Origin` and need none.

## Not covered

- Safari's 7-day cap on cookies set by cloaked third-party hosts does not apply, as both hosts resolve
  to the same Cloudflare addresses; see [cookie-verification.md](cookie-verification.md).
- If the site and the API ever stop being same-site (for example the site moves to `*.pages.dev`,
  which is on the Public Suffix List), the cookie would no longer be sent and this design would not work.
