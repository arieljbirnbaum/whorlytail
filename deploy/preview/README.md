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
that slug with Vite `base` set to `/r/<slug>/app/` and uploads it under the shared
Pages preview branch. The Origin header is still only the host
(`https://whorlytail-preview.ailurid.app`); the path does not affect CORS or the
`__Host-session` cookie on the API.

A publish replaces the whole preview Pages deployment with the assembled tree for
that one slug (one live path at a time). Production Pages (`whorlytail.ailurid.app`)
and the `production` tag stay unchanged.

The preview API uses its own accounts database and tenants directory. It does not
share production data. Mail on preview is isolated: `deploy/preview/config.yaml`
uses `delivery.kind: log` and `appOrigin: https://whorlytail-preview.ailurid.app`.
Preview deploys set `WHORLYTAIL_CONFIG_SOURCE` to that file so preview never
requires `WHORLYTAIL_SMTP_PASSWORD` and never embeds production reset links.

## Automatic pull request previews

[Preview pull request](../../.github/workflows/preview-pr.yml) runs when
[CI](../../.github/workflows/ci.yml) completes. The job starts only when that
run's conclusion is `success`, the triggering event is `pull_request`, and
`head_repository.full_name` equals this repository. Fork pull requests never
enter the job and never receive `preview` environment secrets. A docs-only
pull request (`code=false` from `.github/scripts/classify-changes.sh`) is
left unpublished so it cannot replace the shared preview site.

The workflow file that handles `workflow_run` is the copy on the default branch.
Scripts that SSH, seed, or publish therefore come from the default-branch
checkout. The web client is built from the pull request head SHA
(`github.event.workflow_run.head_sha`). When that head has no `web/package.json`,
the job publishes nothing. After a successful publish the workflow
posts or updates one sticky comment marked `<!-- whorlytail-preview -->` with
the preview URL, the deployed commit, whether the preview server binary was
updated or reused, and a demo-account dataset note. The comment never includes
a password or other secret.

If the pull request changes a server path (`core/**`, `server/**`,
`deploy/server/**`, `deploy/preview/config.yaml`, `cabal.project`, or a
`*.cabal` file), the job installs the arm64 binary from that green CI run onto
the preview service before publishing the site. Markdown under those trees is
ignored, matching CI's docs-only skip, except `core/README.md` and
`core/CHANGELOG.md`. Other pull requests reuse the binary already on the
preview host so a web-only preview stays fast.

The job refuses unless the newest `pull_request` or `workflow_dispatch` CI run
of that exact commit succeeded (`deploy/preview-green-checks-run.sh`). A push CI
run does not count.

### What a pull request preview talks to

A build at `/r/pr-<number>/app/` answers from an in-memory simulated server with sample plans, and
never calls the preview API. The chip at the bottom left, open by default with `?debug=sync`,
switches faults. Edits stay in that browser. A manual Publish site preview dispatch uses a branch
slug, so its client talks to the preview API.

## What to dispatch

Push does not publish or deploy. These workflows stay available as a manual
fallback.

| Workflow | Environment | Ref | Effect |
| --- | --- | --- | --- |
| [Preview pull request](../../.github/workflows/preview-pr.yml) | `preview` | pull request head after green CI | Same-repo only. Publishes `/r/pr-<number>/app/`. Deploys the preview server when server paths changed. Comments on the pull request. |
| [Deploy preview server](../../.github/workflows/deploy-preview.yml) | `preview` | any | Input `mode=deploy` installs the CI arm64 binary for that commit on the preview service paths. Input `mode=verify` runs the same seed + cookie check as Verify preview. Does not move the `production` tag. |
| [Publish site preview](../../.github/workflows/publish-preview.yml) | `preview` | any | Builds the client at `/r/<slug>/app/` with the preview `apiOrigin` / `serverName`, uploads to the Pages preview branch. Leaves production Pages unchanged. |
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

Automatic pull request publishes reseed `demo` only when the `preview`
environment secret `DEMO_PASSWORD` is set. That reseed deletes any existing
`demo` account and creates it again with that stable password, so click-testing
keeps the same login across pushes. When `DEMO_PASSWORD` is unset, automatic
publishes leave the existing demo account intact. Manual Verify preview and
Deploy preview `mode=verify` still delete and reseed `demo`. Those verify runs
use `DEMO_PASSWORD` when it is set; otherwise they generate a one-time password
and upload it as the short-lived `preview-verify-secret` artifact.

Add `DEMO_PASSWORD` as a secret on the `preview` environment before relying on
automatic reseeds. Do not put the value in the repository, a ticket, or a log.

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
| `WHORLYTAIL_PORT` | `8711` |
| `WHORLYTAIL_SERVER_NAME` | `whorlytail-preview.ailurid.app` |
| `WHORLYTAIL_ALLOWED_ORIGIN` | `https://whorlytail-preview.ailurid.app` |
| `WHORLYTAIL_API_ORIGIN` | `https://whorlytail-api-preview.ailurid.app` (site publish) |
| `CLOUDFLARE_PAGES_PREVIEW_BRANCH` | `preview` |

Also set: `SSH_*`, `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_PAGES_PROJECT`, and secrets
`SSH_PRIVATE_KEY` / `CLOUDFLARE_API_TOKEN` (same Pages permission as production).
Optional secret `DEMO_PASSWORD` is the stable preview login for `demo`.
`SERVER_GLIBC` stays a repository variable, shared with production. The preview
service user must not be able to read production data or `/etc/whorlytail/server.env`.

## Cloudflare and DNS (operator)

These steps change live DNS and Pages. Do them only with explicit approval.
They are already applied on the `ailurid.app` zone and the
`bluepine-whorlytail` tunnel; re-check before changing anything.

| Host | Record / route |
| --- | --- |
| `whorlytail-preview.ailurid.app` | Pages custom domain; proxied CNAME → `preview.whorlytail.pages.dev` |
| `whorlytail-api-preview.ailurid.app` | Proxied CNAME → tunnel `259b7677-…cfargotunnel.com`; ingress `http://127.0.0.1:8711` |

Production API stays on `:8710`. Open the client at
`https://whorlytail-preview.ailurid.app/r/<slug>/app/` after a publish.

## Fixture scripts

Helpers under this directory talk to the preview API or the preview host. They do
not touch production paths unless the environment points there by mistake.

| Script | What |
| --- | --- |
| `slugify-ref.sh` | Map a git ref name to the `/r/<slug>/` segment. |
| `resolve-pr.sh` | Resolve an open same-repo pull request head to `pr-<number>`. |
| `classify-server-paths.sh` | Print whether a pull request diff needs a preview server deploy. |
| `issue-invite.sh` | SSH to the host, run `whorlytail-server issue-invite` as the preview service user, print one invite code. |
| `seed-fixtures.py` | Sign up with `deliverSessionAs: "token"` and load the year-scale demo dataset. Accepts `https://…` or on-host `http://127.0.0.1[:port]`. |
| `seed-demo.sh` | `issue-invite.sh` plus local `seed-fixtures.py` against a public API origin. Password on stdin; invite is not printed. |
| `seed-demo-on-host.sh` | `issue-invite.sh`, then run `seed-fixtures.py` on the host against `http://127.0.0.1:8711`. |
| `ensure-demo.sh` | When `DEMO_PASSWORD` is set, delete `demo` if present and reseed on-host with that password. When unset, leave `demo` intact. |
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
