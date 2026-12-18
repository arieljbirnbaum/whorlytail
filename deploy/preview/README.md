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

`<slug>` is the ref name lowercased with non-alphanumerics turned into hyphens
(`deploy/preview/slugify-ref.sh`). Each Publish site preview dispatch builds that
ref with Vite `base` set to `/r/<slug>/app/` and uploads it under the shared Pages
preview branch. The Origin header is still only the host
(`https://whorlytail-preview.ailurid.app`); the path does not affect CORS or the
`__Host-session` cookie on the API.

A dispatch replaces the whole preview Pages deployment with the assembled tree for
that one slug (one live path at a time). Keeping several slugs under `/r/` at once
is a later merge step if it becomes useful; it needs no new certificates.

The preview API uses its own accounts database and tenants directory. It does not
share production data. A branch that changes the server is dogfoodable by deploying
that commit to preview; the preview site build points at the preview API.

Mail on preview is isolated: `deploy/preview/config.yaml` uses `delivery.kind: log` and
`appOrigin: https://whorlytail-preview.ailurid.app`. Deploy preview sets
`WHORLYTAIL_CONFIG_SOURCE` to that file so preview never requires
`WHORLYTAIL_SMTP_PASSWORD` and never embeds production reset links.

## What to dispatch

Neither workflow runs on push. Both are `workflow_dispatch` only, and only when an
operator asks.

| Workflow | Environment | Ref | Effect |
| --- | --- | --- | --- |
| [Deploy preview server](../../.github/workflows/deploy-preview.yml) | `preview` | any | Input `mode=deploy` installs the CI arm64 binary for that commit on the preview service paths. Input `mode=verify` runs the same seed + cookie check as Verify preview (usable before that workflow exists on the default branch). Does not move the `production` tag. |
| [Publish site preview](../../.github/workflows/publish-preview.yml) | `preview` | any | Builds the client at `/r/<slug>/app/` with the preview `apiOrigin` / `serverName`, uploads to the Pages preview branch. Leaves production Pages unchanged. |
| [Verify preview](../../.github/workflows/verify-preview.yml) | `preview` | any | Deletes `demo` if present, seeds and cookie-proves on the host against `http://127.0.0.1:8711` (avoids Cloudflare 1010 from Actions egress), uploads a JSON report plus a short-lived password artifact for SPA screenshots elsewhere. Does not deploy. GitHub lists this dispatch only after the file is on the default branch. |

Both refuse unless the newest `pull_request` or `workflow_dispatch` CI run of that
exact commit succeeded (`deploy/preview-green-checks-run.sh`). A push CI run does
not count. The arm64 artifact must still be present for a server deploy
(`deploy/server/download-built-server.sh`).

Deploy the preview server before publishing a site build that needs new API
behaviour. Publish the site whenever the client on that ref should be reachable
under `/r/<slug>/app/`.

## GitHub Environment `preview`

The `preview` environment is separate from `server`. Reuse
`deploy/server/deploy.sh` and `deploy/site/publish.sh`; only the variable values
differ. Fixture scripts (`issue-invite.sh`, `delete-account.sh`, …) read
`SSH_*`, `SERVICE_USER`, `ENV_FILE`, and `BINARY_PATH` from the environment; they
do not hard-code paths.

Live layout on `bluepine` (as of AIL-104):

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
`SERVER_GLIBC` stays a repository variable, shared with production. The preview
service user must not be able to read production data or `/etc/whorlytail/server.env`.

## Cloudflare and DNS (operator)

These steps change live DNS and Pages. Do them only with explicit approval.
As of AIL-104 they are already applied on the `ailurid.app` zone and the
`bluepine-whorlytail` tunnel; re-check before changing anything.

| Host | Record / route |
| --- | --- |
| `whorlytail-preview.ailurid.app` | Pages custom domain; proxied CNAME → `preview.whorlytail.pages.dev` |
| `whorlytail-api-preview.ailurid.app` | Proxied CNAME → tunnel `259b7677-…cfargotunnel.com`; ingress `http://127.0.0.1:8711` |

Production API stays on `:8710`. The Pages `preview` branch alias is empty until
the first Publish site preview; until then the custom domain may still show
production content. Deploy the preview server, then publish the site, only when
an operator asks (after CI is green for that commit).

Open the client at `https://whorlytail-preview.ailurid.app/r/<slug>/app/` after a publish.

## Fixture scripts

Helpers under this directory talk to the preview API or the preview host. They do
not touch production paths unless the environment points there by mistake.

| Script | What |
| --- | --- |
| `slugify-ref.sh` | Map a git ref name to the `/r/<slug>/` segment. |
| `issue-invite.sh` | SSH to the host, run `whorlytail-server issue-invite` as the preview service user, print one invite code. |
| `seed-fixtures.py` | Sign up with `deliverSessionAs: "token"`, create plan `Demo`, three goals, a parent link, a dependency edge, one track, a current-week cycle, and schedule those goals onto the cycle. Accepts `https://…` or on-host `http://127.0.0.1[:port]`. |
| `seed-demo.sh` | `issue-invite.sh` plus local `seed-fixtures.py` against a public API origin. Password on stdin; invite is not printed. |
| `seed-demo-on-host.sh` | `issue-invite.sh`, then run `seed-fixtures.py` on the host against `http://127.0.0.1:8711`. |
| `delete-account.sh` | SSH `delete-account USERNAME --confirm` on the preview service. |
| `verify-cookie-localhost.py` | Cookie log-in wire proof against loopback (`deliverSessionAs: "cookie"`, `__Host-session`, authenticated `/query`). Password on stdin. |
| `verify-cookie-login.mjs` | Playwright cookie log-in against a live site/API (for agents that can pass Cloudflare). Password on stdin; writes screenshots. |
| `ci-verify.sh` | Idempotent delete of `demo`, on-host seed, loopback cookie proof; writes report + password file for a separate SPA screenshot step. |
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
chat, or logs. `seed-fixtures.py` prints only the username, plan URI, goal URIs,
and backlog version.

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
