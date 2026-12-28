# Web client inventory

What the Whorlytail web client contains, and what the data-layout design still leaves out.
The path on the site is `/app/`. `site/index.html` stays the coming-soon page. The name `/app/`
is still open. The session cookie is host-wide, so the path does not split the session.

The client is a React, TypeScript, Vite, and Redux Toolkit app in `web/`. How it is put together
is in [web-client-architecture.md](web-client-architecture.md).

`web/public/config.json` names the two settings the page reads (`apiOrigin`, `serverName`) and
leaves both empty, which sends requests to the page's own origin. The committed file has no
deployment host names. A build writes `web/dist` with Vite `base` `/app/`. `web/write-config.sh`
replaces `web/dist/config.json` from `WHORLYTAIL_API_ORIGIN` and `WHORLYTAIL_SERVER_NAME`. Those
are GitHub Actions variables on the `server` environment, the same place as the server's host
settings, and they are not credentials. `WHORLYTAIL_SERVER_NAME` is the variable the server deploy
already uses. `WHORLYTAIL_API_ORIGIN` is only for this file.

## Implemented in this client

- The open-plan calendar: every plan's tracks side by side, with pan, zoom, and the `Now` latch.
- A typed client for the whole wire contract, generated from `wire/schema/`. An answer with an
  unknown or missing field is refused.
- The plan list, the account profile, and one `snapshot` query per plan. Each read sends the
  version the client holds, and `{"unmodified": null, "version": …}` leaves the stored data as is.
- A copy of the last confirmed state in IndexedDB, and a durable outbox of unsent commands. Both
  survive a reload, a lost connection, and an expired session. Signing out deletes both.
- Every plan and backlog command, applied locally before the server answers. No screen issues
  them yet.
- Sync states with their screens: slow, offline, server error, rate limit, ended session, a
  rejected edit, and a conflict that asks which version to keep.
- Sign-up, log-in, email verification, password reset, and sign-out, with a starter plan for a new
  account. An expired session asks for the password over the calendar.
- Cookie sessions. Requests use `credentials: 'include'`, and the client never reads
  `__Host-session`.
- A simulated server with sample plans and a fault switcher, in pull request previews only. There,
  `?api=live` switches to the pull request's own API on the same origin.

Local trial, from `web/`, after `npm ci` and `npm run certificate`:

- `npm run dev:preview` runs the client against the simulated server.
- `npm run e2e` runs the browser tests against `harness/web/stub.mjs`, which can arm errors and
  delays. It covers the default build and the preview build in Chromium, Firefox, and WebKit.
- Against the real server: build `exe:whorlytail-server`, set `WHORLYTAIL_SERVER` to that binary,
  then `npm run e2e:integration`. `harness/web/integration-front.mjs` boots the server with
  `harness/web/integration-config.yaml` and serves `dist`.

`npm test` runs the unit tests.

## Designed and not in this client

- Account settings: changing the email, the password, or the time zone.
- Any screen that edits: goals, schedule, dependencies, tracks, and cycles.
- Dependency indexes in both directions beyond the flat `blocks` list.
- Plan, Do, and Review screens. Specs under
  [plan-do-review/](plan-do-review/): [plan.md](plan-do-review/plan.md),
  [plan-ui.md](plan-do-review/plan-ui.md) (desktop Plan locks),
  [do.md](plan-do-review/do.md), [do-ui.md](plan-do-review/do-ui.md) (desktop Do locks),
  [review.md](plan-do-review/review.md),
  [review-ui.md](plan-do-review/review-ui.md) (desktop Review locks),
  [00-modes.md](plan-do-review/00-modes.md), [modes-ui.md](plan-do-review/modes-ui.md)
  (shell / Focus chrome), [ui-draft.md](plan-do-review/ui-draft.md).
- Punting gestures.
- A distinct “missed” past reading beyond finished and cancelled goals.
- Packed copies for a timeline, a hierarchy, or a goal detail. Those wait until the views exist.
  The web UX and UI tickets are still empty, so which fields each screen reads together is open.
- Interning UUID goal ids to dense integers.
- Profile `setTimeZone`, plan rename, and plan zone.
- `Clear-Site-Data` on log-out.
- A version per goal, and returning the operations after a sequence. A stale write refetches the
  whole query.
- Publishing the static files. [Publish site](../../.github/workflows/publish-site.yml) is
  `workflow_dispatch` only, only for the default branch, and only when the merged
  pull request into master that introduced the commit has a successful CI run on
  its head and that head's tree is the commit's tree. The run is the newest
  pull request or manual CI run of that head. A commit with no such pull request
  publishes nothing unless a manual CI run of that exact commit succeeded. It builds
  `web/dist`, runs
  `web/write-config.sh dist/config.json` with the `server` environment variables, and
  copies `site/` to the publish root and `web/dist` to `app/`. `/` stays the coming-soon
  page. `/app/` is this client. Wrangler uploads that
  directory to the existing Pages project. The host names stay in those variables.
  A dispatch publishes nothing until the `server` environment has the secret
  `CLOUDFLARE_API_TOKEN` and the variables `CLOUDFLARE_ACCOUNT_ID` and
  `CLOUDFLARE_PAGES_PROJECT`. The Pages production branch has to be the repository default
  branch. A later Git build of `site/` still publishes only that directory and replaces this
  upload. [Web client files](../../.github/workflows/web-client.yml) still only builds the
  `whorlytail-web-dist` artifact and does not copy it to a host.
  The path under the site is still `/app/`, and that name is still open.
- Bearer tokens, and the server's rule that `Authorization` wins over the cookie. This client
  never sends `Authorization`.
