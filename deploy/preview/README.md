# Whorlytail preview stack

Preview is a second site and a second API, isolated from production data. Cookie
sessions work because both hosts sit under `ailurid.app` (same site) and the
preview API allows exactly the preview site origin.

| Role | Host |
| --- | --- |
| Preview site | `https://whorlytail-preview.ailurid.app` |
| Preview API | `https://whorlytail-api-preview.ailurid.app` |
| Entity `serverName` | `whorlytail-preview.ailurid.app` |

There is **one** preview site hostname. Per-branch DNS names are not used:
Cloudflare's free Universal SSL covers the apex and one label under it, so hosts
stay one label deep. The git ref is embedded in the path instead:

```text
https://whorlytail-preview.ailurid.app/r/<slug>/app/
```

A successful same-repo pull request CI run publishes that head automatically.
The slug is `pr-<number>` (`pr-42` for pull request 42). That name stays stable
across pushes, stays unique after `slugify-ref.sh` would truncate a long branch,
and is what the sticky pull request comment links. A manual
[Publish site preview](../../.github/workflows/publish-preview.yml) dispatch still
maps the selected ref with `deploy/preview/slugify-ref.sh`. Each publish builds
that slug with Vite `base` set to `/r/<slug>/app/`.

The preview API host works the same way. `/` is the shared preview API, and
`/r/pr-<number>/` is the API of one pull request:

```text
https://whorlytail-api-preview.ailurid.app/r/pr-<number>/
```

The Origin header is only the host (`https://whorlytail-preview.ailurid.app`), so
the paths do not affect CORS.

A Pages upload replaces the whole preview site. The preview host therefore keeps
the built client of every open pull request, and each upload contains all of them.
Two uploads may overlap: when the stored clients changed during an upload, it
uploads again. A manually published branch is not stored, so it stays only until
the next upload. When an upload was cancelled or failed, the site may lack a page or
still have one of a closed pull request. Any later upload corrects that; to start one, rerun
the failed workflow run. Production Pages (`whorlytail.ailurid.app`) and the `production`
tag stay unchanged.

The shared preview API uses its own accounts database and tenants directory. It does not
share production data. Mail on preview is isolated: `deploy/preview/config.yaml`
uses `delivery.kind: log` and `appOrigin: https://whorlytail-preview.ailurid.app`.
Preview deploys set `WHORLYTAIL_CONFIG_SOURCE` to that file so preview never
requires `WHORLYTAIL_SMTP_PASSWORD` and never embeds production reset links.

## Automatic pull request previews

[Preview pull request](../../.github/workflows/preview-pr.yml) runs when
[CI](../../.github/workflows/ci.yml) completes. The job starts only when that
run's conclusion is `success`, the triggering event is `pull_request`, and
`head_repository.full_name` equals this repository. Fork pull requests never
enter the job and never receive `preview` environment secrets, and neither do pull
requests that Dependabot starts. A pull request gets
a preview when it changes `web/`, `server/`, `deploy/`, or a server path from the
list below. Markdown does not count. Any other pull request deploys and publishes
nothing.

The workflow file that handles `workflow_run` is the copy on the default branch.
Scripts that SSH, seed, or publish therefore come from the default-branch
checkout. The job holds the preview secrets, so it runs none of the pull request's code:
the CI run that just passed built the web client in its preview client job, which has no
secrets, and uploaded it as an artifact. When that head has no `web/package.json`,
the job publishes nothing. After a successful publish the workflow
posts or updates one sticky comment marked `<!-- whorlytail-preview -->` with
the site URL, the API URL, the deployed commit, and a demo-account dataset note.
The comment never includes a password or other secret.

Every previewed pull request gets its own API: a systemd instance with its own
databases and demo account. It runs the arm64 server from that green CI run with the
pull request's `deploy/preview/config.yaml`. CI builds that server from the pull
request merged with `master`, also when only the client changes, so the client never
meets an older server than `master` had at that CI run.

The server paths are `core/**`, `server/**`, `wire/**`, `deploy/server/**`,
`deploy/preview/config.yaml`, `cabal.project`, and `*.cabal` files. Markdown under
those trees is ignored, except `core/README.md` and `core/CHANGELOG.md`.

No pull request changes the shared preview. Dispatch Deploy preview server on
`master` to update it.

Every push starts the instance again with empty databases, so a pull request may
edit its own migrations. That also ends the sessions of the previous push.

[Close pull request preview](../../.github/workflows/close-pr-preview.yml) runs when
a same-repo pull request closes. It removes the instance, its route, its data and its
stored client, then publishes the site without it. It uses `pull_request_target`, so a
pull request cannot change what it does, and it checks out only the default branch. GitHub
may cancel it when another run for the same branch is waiting. A preview run therefore removes
whatever belongs to closed pull requests when it deploys, or when its own pull request has closed or
has a newer commit.

The job refuses unless the newest `pull_request` or `workflow_dispatch` CI run
of that exact commit succeeded (`deploy/preview-green-checks-run.sh`). A push CI
run does not count.

### What a pull request preview talks to

A build at `/r/pr-<number>/app/` answers from an in-memory simulated server with sample plans.
The chip at the bottom left, open by default with `?debug=sync`, switches faults. Edits stay in
that browser.

`/r/pr-<number>/app/?api=live` uses the pull request's own API instead. The two keep separate
local storage. The client has no sign-in screen yet, so it starts signed out. To sign in, run
this in the browser console of that page, then press `Sign in to sync`:

```js
const { apiOrigin } = await (await fetch("config.json")).json();
await fetch(`${apiOrigin}/rpc`, {
  method: "POST",
  credentials: "include",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    account: {
      command: "logIn",
      username: "demo",
      password: prompt("Preview demo password"),
      deliverSessionAs: "cookie",
    },
  }),
});
```

A manual Publish site preview dispatch uses a branch slug, so its client always talks to the
shared preview API.

## Pull request instances on the host

| What | Where |
| --- | --- |
| Proxy | `whorlytail-preview-proxy.service`, nginx on `127.0.0.1:8711` |
| Shared preview server | `whorlytail-preview.service` on `127.0.0.1:8712` |
| Instance of pull request N | `whorlytail-preview-pr@N.service` on `127.0.0.1:(18000 + N % 1000)` |
| Its binary, settings and databases | `/srv/whorlytail-preview/prs/pr-N/` |
| Its data filesystem | `/srv/whorlytail-preview/prs/pr-N/data.img`, mounted at `data/` beside it |
| Its environment file | `/etc/whorlytail-preview/prs/pr-N.env` |
| Its route | `/etc/whorlytail-preview-proxy/routes/pr-N.conf` |
| Its built client | `/srv/whorlytail-preview/sites/pr-N.tar.gz` |
| Firewall for all instances | `whorlytail-preview-firewall.service` and its `.timer`, nftables table `inet whorlytail_preview` |
| Log of instance N | `journalctl --namespace=+whorlytail-preview-prs -u whorlytail-preview-pr@N` |

The unit has the hardening of the server's own unit and `MemoryMax=512M`. An instance sees only its
own directory under `/srv` and only its own processes, and can listen only on its own port. It cannot
use Unix sockets or share memory with other processes.
`whorlytail-preview-prs.slice` limits all instances together to 2 GB of memory and one CPU. Inviting
the demo account runs the pull request's binary too, under the same restrictions, without a port and
for at most 30 seconds.

Instances run as `whorlytail-preview-pr`, a user that nothing else has. The firewall lets that user
answer connections but not open any, so an instance cannot reach production on 8710, the shared
preview, another instance or another host. An instance does not start unless the rules load. If
something else on the host deletes them, `whorlytail-preview-firewall.timer` loads them again within
about half a minute. Until then, running instances can open connections on the host's loopback address.

What an instance can store is limited too. Its databases are on a 256 MB filesystem, whose space is
taken from the disk when it is deployed. Its temporary files are in memory and count towards
`MemoryMax`. The logs of all instances share a journal of at most 64 MB, apart from the host's. A
server binary or a built client over 128 MB is refused.

At most 8 pull requests have an instance. A ninth deploy fails and names the ones that do, and so
does one whose port another pull request already has.

The proxy removes `/r/pr-N` from the path and passes `Host`, `Origin`, `CF-Connecting-IP`,
`X-Forwarded-Proto` and the CORS headers through. It has to rename the session cookie: browsers
accept `__Host-session` only with `Path=/`, which every pull request would share. The browser
gets `__Secure-whorlytail-pr-session` with `Path=/r/pr-N/`, and the server still receives
`__Host-session`. No other cookie reaches the server.

### What is not isolated

All previews of this repository's pull requests are one trust domain. Do not preview a branch whose
code you would not run beside the others:

- Every page has the origin `https://whorlytail-preview.ailurid.app`. A script in one preview can read
  the browser storage of another and send requests to its API with the visitor's session.
- Every instance runs as the same user. Only the sandbox of the unit keeps them apart.

### Prepare the host

Run this once as root on the host, from a checkout of this repository, and again whenever
`nginx.conf`, `pull-request-route.conf`, `firewall.nft`, `journald@whorlytail-preview-prs.conf` or a
unit in `deploy/preview/pr/` changes. A deploy refuses when the host's copies differ.

```sh
sudo deploy/preview/pr/bootstrap-host.sh check
sudo deploy/preview/pr/bootstrap-host.sh install
```

`check` changes nothing. It prints the state of the services, free memory and disk, and the packages
that `install` would add, or why the host is not ready. It refuses systemd before 259, the version
this is tested with, because an older one may ignore part of the sandbox. The first `install` needs 4 GB free on `/srv`, which is what 8 instances
can take. Do not run Deploy preview server during an `install`; pull request previews wait for it.

`install` installs nginx and nftables from Ubuntu's packages, with the packaged `nginx.service`
masked and `nftables.service` left disabled. It adds the instances' user, loads the firewall, moves
the shared preview server from port 8711 to 8712, and starts the proxy on 8711. The firewall rules
apply only to the instances' user. It refuses when apt would upgrade or remove another package. The
Cloudflare tunnel keeps its ingress. The preview API is away for a few seconds during the first run.
When a step fails or the script is interrupted, it puts back what was running: the previous proxy,
or the shared preview on 8711. Production is not touched. After a loss of power, run `install`
again.

To take all of it back:

```sh
sudo deploy/preview/pr/bootstrap-host.sh undo
```

`undo` removes every pull request instance and stored client, returns the shared preview to 8711,
and removes the proxy, the firewall, the units, the instances' user and journal, and the packages
that `install` added. It stops at the first instance it cannot remove, before it changes the shared
preview. Disable the Preview pull request workflow first, because its next run would fail.

### Deploy or remove one by hand

With the `SSH_*` variables that the fixture scripts use:

```sh
deploy/preview/pr/run-on-host.sh deploy 42 shared
deploy/preview/pr/run-on-host.sh list
deploy/preview/pr/run-on-host.sh remove 42
```

`shared` runs a copy of the shared preview's binary and settings, which may be older than
`master`. To run the binary of a CI artifact instead, as the workflow does, replace `shared`
with the artifact directory and a settings file: `deploy 42 artifact deploy/preview/config.yaml`.

## What to dispatch

Push does not publish or deploy. These workflows stay available as a manual
fallback.

| Workflow | Environment | Ref | Effect |
| --- | --- | --- | --- |
| [Preview pull request](../../.github/workflows/preview-pr.yml) | `preview` | pull request head after green CI | Same-repo only. Deploys the pull request's own API at `/r/pr-<number>/` and publishes `/r/pr-<number>/app/`. Comments on the pull request. |
| [Close pull request preview](../../.github/workflows/close-pr-preview.yml) | `preview` | closed pull request | Same-repo only. Removes both. |
| [Deploy preview server](../../.github/workflows/deploy-preview.yml) | `preview` | any | Input `mode=deploy` installs the CI arm64 binary for that commit on the preview service paths. Input `mode=verify` runs the same seed + cookie check as Verify preview. Does not move the `production` tag. |
| [Publish site preview](../../.github/workflows/publish-preview.yml) | `preview` | any | Builds the client at `/r/<slug>/app/` with the preview `apiOrigin` / `serverName`, uploads it beside the open pull requests to the Pages preview branch. Leaves production Pages unchanged. |
| [Verify preview](../../.github/workflows/verify-preview.yml) | `preview` | any | Deletes `demo` if present, seeds and cookie-proves on the host against `http://127.0.0.1:8711` (avoids Cloudflare 1010 from Actions egress), uploads a JSON report plus a short-lived password artifact for SPA screenshots elsewhere. Does not deploy. |

Dispatch workflows refuse unless the newest `pull_request` or `workflow_dispatch`
CI run of that exact commit succeeded. The arm64 artifact must still be present
for a server deploy (`deploy/server/download-built-server.sh`).

Deploy the preview server before publishing a site build that needs new API
behaviour. Automatic pull request previews do that classification themselves.

## Demo account and seed data

`seed-fixtures.py` signs up and loads a year-scale dataset relative to run time:
about six months past through six months future. The demo account `demo` gets
three plans (Studio, Homestead, Health), seven tracks with weekly, biweekly,
ten-day, three-week, monthly, and quarterly cycles, cycles across past, current,
and future, unfinished past cycles for Focus Unfinished Business and Review,
scheduled goals, unscheduled backlog items, parent links, dependency edges, and
due dates.

Passwords and invite codes stay off argv and out of stdout, stderr, and logs.

Each pull request instance gets its own `demo` account on every deploy. Its password
is the `preview` environment secret `DEMO_PASSWORD`, so click-testing keeps the same
login across pushes and pull requests. When the secret is unset, each deploy
generates a password and stores it on the host, readable by root only, in
`/etc/whorlytail-preview/prs/pr-<number>.demo-password`.

Automatic previews never change `demo` on the shared preview. Manual Verify preview
and Deploy preview `mode=verify` delete and reseed it. Those runs use
`DEMO_PASSWORD` when it is set; otherwise they generate a one-time password and
upload it as the short-lived `preview-verify-secret` artifact.

Do not put the password in the repository, a ticket, or a log.

## GitHub Environment `preview`

The `preview` environment is separate from `server`. Reuse
`deploy/server/deploy.sh` and `deploy/site/publish.sh`; only the variable values
differ. Fixture scripts (`issue-invite.sh`, `delete-account.sh`, …) read
`SSH_*`, `SERVICE_USER`, `ENV_FILE`, and `BINARY_PATH` from the environment; they
do not hard-code paths.

Live layout on `bluepine`:

| Variable | Value |
| --- | --- |
| `SERVICE_USER` / `SERVICE_GROUP` | `whorlytail-preview` (system account, no login shell) |
| `SERVICE_NAME` | `whorlytail-preview` |
| `SYSTEMD_UNIT` | `/etc/systemd/system/whorlytail-preview.service` |
| `APP_DIR` | `/srv/whorlytail-preview/app` |
| `BIN_DIR` / `BINARY_PATH` | `/srv/whorlytail-preview/app/bin` / `…/whorlytail-server` |
| `WHORLYTAIL_CONFIG` | `/srv/whorlytail-preview/app/config.yaml` (content from `deploy/preview/config.yaml` via `WHORLYTAIL_CONFIG_SOURCE`) |
| `ENV_DIR` / `ENV_FILE` | `/etc/whorlytail-preview` / `…/server.env` |
| `WHORLYTAIL_ACCOUNTS_DB` | `/srv/whorlytail-preview/data/accounts.sqlite` |
| `WHORLYTAIL_TENANTS_DIR` | `/srv/whorlytail-preview/data/tenants` |
| `SERVICE_REQUIRES` / `SERVICE_AFTER` | `local-fs.target` (preview data is on the `/srv` ext4 disk) |
| `SERVICE_REQUIRES_MOUNTS` | `/srv/whorlytail-preview/app /srv/whorlytail-preview/data` |
| `SERVICE_READ_WRITE_PATHS` | `/srv/whorlytail-preview/data` |
| `WHORLYTAIL_PORT` | `8712` (the proxy has `8711`; a deploy keeps the port already in `ENV_FILE`) |
| `WHORLYTAIL_SERVER_NAME` | `whorlytail-preview.ailurid.app` |
| `WHORLYTAIL_ALLOWED_ORIGIN` | `https://whorlytail-preview.ailurid.app` |
| `WHORLYTAIL_API_ORIGIN` | `https://whorlytail-api-preview.ailurid.app` (site publish) |
| `CLOUDFLARE_PAGES_PREVIEW_BRANCH` | `preview` |

Also set: `SSH_*`, `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_PAGES_PROJECT`, and secrets
`SSH_PRIVATE_KEY` / `CLOUDFLARE_API_TOKEN` (same Pages permission as production).
Optional secret `DEMO_PASSWORD` is the stable preview login for `demo`.
`SERVER_GLIBC` stays a repository variable, shared with production. The preview
service user must not be able to read production data or `/etc/whorlytail/server.env`.

Limit the environment's deployment branches to `master`. Without that limit, a workflow file on any
branch of this repository can ask for these secrets, and `SSH_USER` can use `sudo` on the host that
also runs production. The automatic workflows run on `master` and keep working. The dispatched ones
then accept only `master`.

## Cloudflare and DNS (operator)

These steps change live DNS and Pages. Do them only with explicit approval.
They are already applied on the `ailurid.app` zone and the
`bluepine-whorlytail` tunnel; re-check before changing anything.

| Host | Record / route |
| --- | --- |
| `whorlytail-preview.ailurid.app` | Pages custom domain; proxied CNAME → `preview.whorlytail.pages.dev` |
| `whorlytail-api-preview.ailurid.app` | Proxied CNAME → tunnel `259b7677-…cfargotunnel.com`; ingress `http://127.0.0.1:8711` (the preview proxy) |

Production API stays on `:8710`. Open the client at
`https://whorlytail-preview.ailurid.app/r/<slug>/app/` after a publish.

## Fixture scripts

Helpers under this directory talk to the preview API or the preview host. They do
not touch production paths unless the environment points there by mistake.

| Script | What |
| --- | --- |
| `slugify-ref.sh` | Map a git ref name to the `/r/<slug>/` segment. |
| `resolve-pr.sh` | Resolve an open same-repo pull request head to `pr-<number>`. |
| `classify-preview-paths.sh` | Print whether a pull request gets a preview. |
| `classify-server-paths.sh` | Print whether a pull request diff changes the server. |
| `with-ssh.sh` | Run one command with the SSH key in a temporary file. |
| `pr/bootstrap-host.sh` | Check or prepare the host for pull request instances, or undo that. Runs on the host as root. |
| `pr/run-on-host.sh` | Deploy, remove, list, or invite to pull request instances, and store or collect built clients. |
| `pr/seed-instance.sh` | Create `demo` with the sample data on one pull request's instance. |
| `pr/remove-closed.sh` | Remove the instances and stored clients of pull requests that are not open. |
| `pr/publish-sites.sh` | Upload the preview site with every stored client. |
| `pr/check-live.sh` | Run all of it against a disposable machine. CI's pull request previews job runs this. |
| `issue-invite.sh` | SSH to the host, run `whorlytail-server issue-invite` as the preview service user, print one invite code. |
| `seed-fixtures.py` | Sign up with `deliverSessionAs: "token"` and load the year-scale demo dataset. Accepts `https://…` or on-host `http://127.0.0.1[:port]`. |
| `seed-demo.sh` | `issue-invite.sh` plus local `seed-fixtures.py` against a public API origin. Password on stdin; invite is not printed. |
| `seed-demo-on-host.sh` | Run `seed-fixtures.py` on the host against a loopback API. Invite and password on stdin. |
| `delete-account.sh` | SSH `delete-account USERNAME --confirm` on the preview service. |
| `verify-cookie-localhost.py` | Cookie log-in wire proof against loopback (`deliverSessionAs: "cookie"`, `__Host-session`, authenticated `/query`). Password on stdin. |
| `verify-cookie-login.mjs` | Playwright cookie log-in against a live site/API (for agents that can pass Cloudflare). Password on stdin; writes screenshots. |
| `ci-verify.sh` | Idempotent delete of `demo`, on-host seed, loopback cookie proof; writes report + password file for a separate SPA screenshot step. Uses `DEMO_PASSWORD` when set. |
| `pr-comment.sh` | Post or replace the sticky `<!-- whorlytail-preview -->` pull request comment. |
| `check-seed-live.sh` | Start a throwaway local server and run `seed-fixtures.py` against it. CI's core job runs this after the server build. |
| `check.sh` | Local refusals only; no SSH and no network. |

Export the same SSH and service variables the preview deploy uses (or write them
into a root-only local env file you source). Example seed:

```sh
printf '%s\n' "$PASSWORD" | deploy/preview/seed-demo.sh \
  https://whorlytail-api-preview.ailurid.app \
  whorlytail-preview.ailurid.app \
  demo \
  Europe/Berlin
```

The password and invite code stay off argv. Do not paste either into tickets,
chat, or logs. `seed-fixtures.py` prints only non-secret summary counts.

To rebuild fixtures for the same username, delete the account first:

```sh
deploy/preview/delete-account.sh demo
```

## Local check

```sh
deploy/preview/check.sh
deploy/site/check.sh
```

CI's site publisher job runs both.
