# Web client inventory

What the Whorlytail web client contains, and what the data-layout design still leaves out.
The path on the site is `/app/`. `site/index.html` stays the coming-soon page. The name `/app/`
is still open. The session cookie is host-wide, so the path does not split the session.

The client is a TypeScript and Vite app in `web/`. It does not use a UI framework. A goal row
is updated when that goal's record is a different object, which is enough for one changed goal.
`web/public/config.json` names the two settings the page reads (`apiOrigin`, `serverName`) and
leaves both empty, so a build that has not been given host settings does not start the client.
The committed file has no deployment host names. A build writes `web/dist` with Vite `base`
`/app/`. `web/write-config.sh` replaces `web/dist/config.json` from `WHORLYTAIL_API_ORIGIN` and
`WHORLYTAIL_SERVER_NAME`. Those are GitHub Actions variables on the `server` environment, the
same place as the server's host settings, and they are not credentials. `WHORLYTAIL_SERVER_NAME`
is the variable the server deploy already uses. `WHORLYTAIL_API_ORIGIN` is only for this file.

## Implemented in this client

- Cookie sessions only. Sign-up, log-in, log-out, and change password. `signUp` and `logIn` send
  `deliverSessionAs: "cookie"`. Later calls use `credentials: 'include'` and do not read
  `__Host-session`.
- Sign-up sends an invite code, because the server redeems one, and a time zone. The field starts
  with the browser's zone so it can be confirmed or replaced. There is no separate app-settings
  zone above the account zone.
- The plan list and `createPlan`. Reads and writes for that list use `accounts.revision`.
- The plan `goals`, `blocks`, and `parents` queries for one open plan, and `setGoal`, `setState`,
  `removeGoal`, `addDependencyEdge`, `removeDependencyEdge`, `setParent`, and `unsetParent`.
  Removing a dependency that carried a parent also drops that parent link locally.
- Conditional `tracks`, `schedule`, and `dues` queries for the same plan log, with track, cycle,
  schedule, and due commands (including `bulk` and a client-side punt composition).
- The open plan paints as the Do view (Plan / Do / Review): Past / Now / Next / further bands,
  detail budgets, signposts, current-cycle prominence, overdue strain markers, and a hidden
  Experiments panel for the UX candidates in [plan-do-review/do.md](plan-do-review/do.md).
  Opening still does not scroll to Now (past can fill the first frame). Visual hierarchy is flat
  enough that experiments are hard to judge; both are presentation debt in
  [plan-do-review/ui-draft.md](plan-do-review/ui-draft.md) until bare function and the full model
  are in hand.
- Goal records live in a map keyed by goal id. The screen reads that map, not the wire array.
  Wire goals are `{goal, state, title, description}`. Dependency edges are `{blocker, blocked}`.
  Parent links are `{child, parent}`. Tracks nest cycles with `interval` `DateTime` bounds;
  schedule rows are `{goal, cycle}`; dues are `{goal, due}`.
- Two copies for one plan: the confirmed snapshot and its `version`, and the visible copy, which
  is the confirmed goals, blocks, parents, tracks, schedule, and dues plus commands this tab has
  sent and not had confirmed. The screen binds to the visible copy.
- An accepted write is `{"accepted": null, "version": ...}`. The client applies the command
  itself. Commands for one plan go out one at a time, each with its own `idempotencyKey` and the
  confirmed version. A refusal drops that command. HTTP 412 refetches the full `goals`, `blocks`,
  `parents`, `tracks`, `schedule`, and `dues` results (the request omits `version`) and replays
  the commands still waiting.
- A fresh snapshot merges by goal id and keeps the same object when the fields did not change.
  Unchanged edges, parent links, and track/schedule/due rows keep object identity the same way.
- The confirmed plan list and the confirmed goals, blocks, parents, tracks, schedule, and dues of
  the open plan, with their versions, are stored in IndexedDB (`whorlytail`), not `localStorage`.
  A reload checks the session before it paints that copy, then sends a conditional read. A
  matching version answers `{"unmodified": null, "version": …}` and the painted data stays.
  Log-out deletes the database. A session that has ended, and a request the server answers as not
  signed in, delete it too, so the stored copy is not shown first.
- Parsers of server responses and of the stored copy reject an object that has a field they do
  not name. A missing field is rejected the same way. A version match is tagged `unmodified`
  and has no `result`. An accepted write may omit `version` when the command is not a
  working-data command.
- `sessionExpired` (401), rate-limit refusals (429 and 503, using `Retry-After` when the browser
  exposes it), and 403 `originNotAllowed` each show their own message. A wrong password stays
  distinct from a session that ended.
- Fault-injection browser tests use `harness/web/stub.mjs` (armed errors, write/query delays,
  out-of-band mutate). Happy-path Playwright flows run against the real `whorlytail-server`
  (`delivery.kind: log`) through `harness/web/integration-front.mjs`.

Local trial, from `web/`, after `npm ci` and `npm run certificate`:

- `WHORLYTAIL_WEB_BASE=/app/ npm run build` then `npm run serve`, and open
  `https://127.0.0.1:8443/app/`. The invite printed by the stub is `dev-invite`. The certificate is
  local. The stub covers fault-injection cases only; full account and plan flows need the real
  server (below).
- Or `npm run dev-api` in one shell and `npm run dev` in another. The dev server is
  `https://127.0.0.1:5173/app/` and proxies `/rpc` and `/query`.
- Against the real server: build `exe:whorlytail-server`, set `WHORLYTAIL_SERVER` to that binary,
  then `npm run e2e:integration`. The HTTPS front boots the server with
  `harness/web/integration-config.yaml` and serves `dist`.

`npm test` is the in-memory model. `npm run e2e` runs fault-injection browsers against the stub.
`npm run e2e:integration` runs the happy-path suite against the Haskell server.

## Designed and not in this client

- Dependency indexes in both directions beyond the flat `blocks` list the screen already paints.
- Plan and Review screens (Do is the open-plan surface; mode chrome names Do only). Specs under
  [plan-do-review/](plan-do-review/): [plan.md](plan-do-review/plan.md),
  [plan-ui.md](plan-do-review/plan-ui.md) (desktop Plan locks),
  [do.md](plan-do-review/do.md), [do-ui.md](plan-do-review/do-ui.md) (desktop Do locks),
  [review.md](plan-do-review/review.md),
  [review-ui.md](plan-do-review/review-ui.md) (desktop Review locks),
  [00-modes.md](plan-do-review/00-modes.md), [modes-ui.md](plan-do-review/modes-ui.md)
  (shell / Focus chrome), [ui-draft.md](plan-do-review/ui-draft.md).
- Punting gestures beyond the session `puntGoal` composition helper (no drag/swipe on the screen yet).
- A distinct “missed” past reading beyond finished and cancelled goals.
- Packed copies for a timeline, a hierarchy, or a goal detail. Those wait until the views exist.
  The web UX and UI tickets are still empty, so which fields each screen reads together is open.
- Interning UUID goal ids to dense integers.
- One removal updating every derived index before render. Local overlay clears edges and parent
  links that touch a removed goal, clears schedule and due for that goal, and clears schedule
  rows for a removed cycle.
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
