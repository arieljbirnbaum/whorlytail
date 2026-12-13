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

## What to dispatch

Neither workflow runs on push. Both are `workflow_dispatch` only, and only when an
operator asks.

| Workflow | Environment | Ref | Effect |
| --- | --- | --- | --- |
| [Deploy preview server](../../.github/workflows/deploy-preview.yml) | `preview` | any | Installs the CI arm64 binary for that commit on the preview service paths. Does not move the `production` tag. |
| [Publish site preview](../../.github/workflows/publish-preview.yml) | `preview` | any | Builds the client at `/r/<slug>/app/` with the preview `apiOrigin` / `serverName`, uploads to the Pages preview branch. Leaves production Pages unchanged. |

Both refuse unless the newest `pull_request` or `workflow_dispatch` CI run of that
exact commit succeeded (`deploy/preview-green-checks-run.sh`). A push CI run does
not count. The arm64 artifact must still be present for a server deploy
(`deploy/server/download-built-server.sh`).

Deploy the preview server before publishing a site build that needs new API
behaviour. Publish the site whenever the client on that ref should be reachable
under `/r/<slug>/app/`.

## GitHub Environment `preview`

Create an environment named `preview`, separate from `server`. Reuse
`deploy/server/deploy.sh` and `deploy/site/publish.sh`; only the variable values
differ. Paths, the systemd unit name, the listen port, the databases, and the
allowed origin must not be the production ones.

| Name | Kind | What |
| --- | --- | --- |
| `SSH_*` / `SERVICE_*` / `APP_DIR` / `BIN_DIR` / `BINARY_PATH` / `ENV_*` / `SYSTEMD_UNIT` / `WHORLYTAIL_PORT` / `WHORLYTAIL_ACCOUNTS_DB` / `WHORLYTAIL_TENANTS_DIR` / `WHORLYTAIL_CONFIG` | as in [server README](../server/README.md) | Preview-specific values on the same host is fine; the accounts DB and tenants dir must be different files/directories from production. |
| `WHORLYTAIL_SERVER_NAME` | variable | `whorlytail-preview.ailurid.app` |
| `WHORLYTAIL_ALLOWED_ORIGIN` | variable | `https://whorlytail-preview.ailurid.app` |
| `WHORLYTAIL_API_ORIGIN` | variable | `https://whorlytail-api-preview.ailurid.app` (site publish only) |
| `CLOUDFLARE_API_TOKEN` | secret | Same permission as production Pages publish. |
| `CLOUDFLARE_ACCOUNT_ID` | variable | Account id. |
| `CLOUDFLARE_PAGES_PROJECT` | variable | The existing Pages project name (same project as production is fine). |
| `CLOUDFLARE_PAGES_PREVIEW_BRANCH` | variable | Pages branch name for the preview custom domain, for example `preview`. Must not be the project's production branch. |

`SERVER_GLIBC` stays a repository variable, shared with production.

## Cloudflare and DNS (operator)

These steps change live DNS and Pages. Do them only with explicit approval.

1. Ensure a successful Pages deploy exists for branch `CLOUDFLARE_PAGES_PREVIEW_BRANCH` (dispatch Publish site preview once the GitHub variables exist, or upload a first preview by hand).
2. In the Pages project: **Custom domains** → add `whorlytail-preview.ailurid.app`, activate it, then in the `ailurid.app` zone set the `whorlytail-preview` CNAME target to the **branch alias** (`<preview-branch>.<project>.pages.dev`), proxied. See Cloudflare's custom branch aliases guide.
3. Publish the preview API on `whorlytail-api-preview.ailurid.app` the same way production reaches its API (typically a Cloudflare tunnel hostname to the preview listen port). Keep production and preview tunnel routes on different hostnames and ports.
4. Confirm certificates cover both one-label names.
5. Fill the `preview` environment variables, deploy the preview server, then publish the preview site.

Open the client at `https://whorlytail-preview.ailurid.app/r/<slug>/app/` after a publish.

## Fixture scripts

Helpers under this directory talk to the preview API or the preview host. They do
not touch production paths unless the environment points there by mistake.

| Script | What |
| --- | --- |
| `slugify-ref.sh` | Map a git ref name to the `/r/<slug>/` segment. |
| `issue-invite.sh` | SSH to the host, run `whorlytail-server issue-invite` as the preview service user, print one invite code. |
| `seed-fixtures.py` | Sign up with `deliverSessionAs: "token"`, create plan `Demo`, three goals, a parent link, and one dependency edge. |
| `seed-demo.sh` | `issue-invite.sh` plus `seed-fixtures.py`. Password on stdin; invite is not printed. |
| `delete-account.sh` | SSH `delete-account USERNAME --confirm` on the preview service. |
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
