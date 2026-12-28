# Pull request previews

Every pull request from a branch of this repository gets a preview: one container with the site and
the API on one origin, run by Dokploy.

- `https://<preview host>/` answers from sample data in the browser. It has a switcher for simulated
  failures.
- `https://<preview host>/?api=live` uses the pull request's own server at `/rpc` and `/query` on the
  same origin. It keeps separate local storage.

The pull request carries one comment with both links. Production and Storybook do not use any of this.

## From a push to a preview

[Preview pull request](../../.github/workflows/preview-pr.yml) runs when a pull request opens, reopens
or gets a push.

1. On an arm64 runner it builds the server, with the same steps as [CI](../../.github/workflows/ci.yml).
   Next to that it builds the site with `npm run build:preview`. Nothing is compiled on the host.
2. It puts both in the image of [Dockerfile](Dockerfile), and `check-image.sh` runs that image and checks
   the site, the API, a session, and that the data outlives the container.
3. It pushes `ghcr.io/arieljbirnbaum/whorlytail-preview:pr-<number>`.
4. `dokploy-preview.sh deploy` tells Dokploy to run that tag, and `pr-comment.sh` writes the comment.
   Dokploy starts the container in the background. A container that fails to start shows in Dokploy, not
   in the workflow.

[Remove pull request preview](../../.github/workflows/preview-pr-cleanup.yml) deletes the preview when
the pull request closes, and says so in the comment. The image stays in the registry.

Pull requests from forks and from Dependabot get no preview: they have no access to the secrets or the
registry. A pull request that changes only documentation gets none either. The previews are not part of
CI, so a failed one does not hold up a production deploy.

## The container

nginx listens on port 8080. It serves the site, with `index.html` for any unknown path outside
`/assets/`, and passes `/rpc` and `/query` to `whorlytail-server` on a loopback port. `/health` answers
204 when both run. The container ends when either of them does.

| Path or variable | What |
| --- | --- |
| `/data/whorlytail.db` | Accounts database |
| `/data/tenants/` | One database per account |
| `DOKPLOY_DEPLOY_URL` | Host name of the preview, which Dokploy sets. It becomes the server name and the only allowed origin. The container refuses to start without it. |

[config.yaml](config.yaml) has the server's settings. Mail is only logged, so a preview needs no SMTP
password and sends nothing. Everything else has to equal production's settings, which `check.sh` tests.
Request limits count each visitor by the `CF-Connecting-IP` header that Cloudflare sets.

A preview starts with no accounts. To make one, open a terminal in its container in Dokploy and run:

```sh
whorlytail-preview issue-invite
```

`seed-fixtures.py` signs up an account with that invite and fills it with a year of plans. It reads the
invite and then the password from stdin, one line each:

```sh
deploy/preview/seed-fixtures.py https://PREVIEW_HOST PREVIEW_HOST demo Europe/Berlin
```

## Settings in GitHub

These are repository settings, not settings of an environment. While one of them is missing, the
workflows skip Dokploy with a notice and still build, check and push the image.

| Name | Kind | What |
| --- | --- | --- |
| `DOKPLOY_URL` | variable | `https://` origin of Dokploy, without a path |
| `DOKPLOY_PREVIEW_APPLICATION_ID` | variable | The Dokploy application that owns the previews |
| `DOKPLOY_API_KEY` | secret | API key of a Dokploy member with access to that application only. Code on any branch of this repository can use it. |
| `CF_ACCESS_CLIENT_ID` | secret | Service token for the Cloudflare Access policy in front of Dokploy |
| `CF_ACCESS_CLIENT_SECRET` | secret | Secret of that service token |

`SERVER_GLIBC` is the repository variable that the [server build](../server/README.md) already uses.

## Settings in Dokploy

One application, with preview deployments turned on:

| Setting | Value |
| --- | --- |
| Source | Docker image `ghcr.io/arieljbirnbaum/whorlytail-preview`. Dokploy replaces the tag for each preview. |
| Registry access | A credential that can read the package, unless the package is public |
| Preview port | 8080 |
| Preview wildcard domain | `*.ailurid.app` |
| Preview HTTPS | Off. The Cloudflare tunnel ends TLS and reaches Traefik over HTTP. |
| Preview limit | At least the number of pull requests that are open at once |
| Volume | A named volume at `/data`, isolated per preview |

## Checks

`deploy/preview/check.sh` checks the scripts and settings without a network or Docker.
`deploy/preview/check-image.sh IMAGE` checks a built image. To build one, put a server binary for the
machine's architecture, built on Ubuntu 26.04 or older, at `artifact/whorlytail-server`, then:

```sh
npm --prefix web run build:preview
docker build --file deploy/preview/Dockerfile --tag whorlytail-preview .
deploy/preview/check-image.sh whorlytail-preview
```

`deploy/preview/check-seed-live.sh SERVER_BIN` runs `seed-fixtures.py` against a local server.
