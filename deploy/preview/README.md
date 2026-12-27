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
Preview deploys install that file, so preview never requires `WHORLYTAIL_SMTP_PASSWORD` and never embeds production reset links.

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
stored client, then publishes the site without it. It waits for
[Pull request closed](../../.github/workflows/pr-closed.yml), a run of the pull request that has no
secrets and does nothing. The removal itself runs from the default branch, so a pull request cannot
change what it does. GitHub starts no such run when the closed pull request conflicts with `master`,
and may cancel one when another run for the same branch is waiting. Each of these runs, and each
preview run that deploys or whose own pull request has closed or has a newer commit, therefore
removes whatever belongs to any closed pull request.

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
| Proxy | `whorlytail-preview-proxy.service`, Caddy on `127.0.0.1:8711` |
| Shared preview server | `whorlytail-preview.service` on `127.0.0.1:8712` |
| Instance of pull request N | `whorlytail-preview-pr@N.service` on a port of `127.0.0.1:18001` to `18050` |
| Its binary, settings and databases | `/srv/whorlytail-preview/prs/pr-N/` |
| Its data filesystem | `/srv/whorlytail-preview/prs/pr-N/data.img`, mounted at `data/` beside it |
| Its port | `whorlytail-preview-pr@N.service.d/port.conf` in `/etc/systemd/system/` |
| Its environment file | `/etc/whorlytail-preview/prs/pr-N.env` |
| Its route, made from its port | the empty file `/etc/whorlytail-preview-proxy/routes/pr-N.PORT` |
| Its built client | `/srv/whorlytail-preview/sites/pr-N.tar.gz` |
| Scripts that the deploy account can run | `/usr/local/lib/whorlytail-preview/`, copies that belong to root |
| Firewall for all preview servers | `whorlytail-preview-firewall.service` and its `.timer`, nftables table `inet whorlytail_preview` |
| Log of instance N | `journalctl --namespace=+whorlytail-preview-prs -u whorlytail-preview-pr@N` |

The unit has the hardening of the server's own unit and `MemoryMax=512M`. An instance sees only its
own directory under `/srv` and only its own processes, and can listen only on its own port. It cannot
use Unix sockets or share memory with other processes.
`whorlytail-preview-prs.slice` limits all instances together to 2 GB of memory and one CPU. Inviting
the demo account runs the pull request's binary too, for at most 30 seconds. It is started by
`whorlytail-preview-pr-invite@N.service`, a copy of the instance's unit without permission to listen.

Instances run as `whorlytail-preview-pr`, a user that nothing else has. The firewall lets that user
and the shared preview's answer connections but not open any, so an instance cannot reach production on 8710, the shared
preview, another instance or another host. An instance does not start unless the rules load. If
something else on the host deletes them, `whorlytail-preview-firewall.timer` loads them again within
about half a minute. Until then, running instances can open connections on the host's loopback address.

What an instance can store is limited too. Its databases are on a 256 MB filesystem, whose space is
taken from the disk when it is deployed. Its temporary files are in memory and count towards
`MemoryMax`. The logs of all instances share a journal of at most 64 MB, apart from the host's. A
server binary or a built client over 128 MB is refused.

At most 8 pull requests have an instance. A ninth deploy fails and names the ones that do.

A deploy gives a pull request the lowest port of the pool that no other instance has and nothing
else listens on. The pull request keeps it across pushes until it is removed. `port.conf` is the only
record: it gives the server its port and the permission to listen there, and every deploy, removal
and `install.yml` makes the proxy's routes from these files again. A dry run of `install.yml` names
a route that does not match them.

The proxy's config never changes. For each request to `/r/pr-N/` it looks for the route file, and
answers 404 when there is none, when its name has no port of the pool, or when the server on that
port does not answer. A deploy adds the file and a removal deletes it, so the next request sees the change,
also on a connection that was already open, and no other request is interrupted. The proxy has no
admin endpoint, runs as a user that exists only while it runs, and can use 256 MB of memory.

The proxy removes `/r/pr-N` from the path and passes `Host`, `Origin`, `CF-Connecting-IP`,
`X-Forwarded-Proto` and the CORS headers through. It has to rename the session cookie: browsers
accept `__Host-session` only with `Path=/`, which every pull request would share. The browser
gets `__Secure-whorlytail-pr-session` with `Path=/r/pr-N/`, and the server still receives
`__Host-session`. No other cookie reaches the server, and a session cookie sent twice does not
either. From an instance's response, the proxy passes on only a well-formed session cookie, without a
domain or another path.

The shared preview's binary comes from a workflow too. It is confined in the same way: it can open no
connection, use no Unix socket, listen only on 8712 and see nothing of production
(`confine.conf`). `install.yml` refuses when production keeps its data or settings somewhere that this
does not hide.

### What is not isolated

All previews of this repository's pull requests are one trust domain. Do not preview a branch whose
code you would not run beside the others:

- Every page has the origin `https://whorlytail-preview.ailurid.app`. A script in one preview can read
  the browser storage of another and send requests to its API with the visitor's session.
- Every instance runs as the same user. Only the sandbox of the unit keeps them apart.

### Prepare the host

Ansible playbooks in [`pr/host`](pr/host) do this. They run on the host itself, from a checkout of
`master`, as an account that may use `sudo`. They need ansible-core 2.20 or later from Ubuntu's
packages, and no collections:

```sh
sudo apt-get install --no-install-recommends ansible-core
cd deploy/preview/pr/host
ansible-playbook install.yml --check --diff
ansible-playbook install.yml
```

Add `--ask-become-pass` to every playbook when `sudo` asks for a password.

Run `install.yml` again whenever a file in `library_sources` of `deploy/preview/pr/layout.sh` changes.
Until then every preview workflow stops with "the preview scripts on this host differ from the ones
of this commit" and changes nothing. Previews that are already deployed keep running. On a host that
is up to date, `install.yml` reports `changed=0` and restarts nothing.

The dry run with `--check --diff` changes nothing. It shows each file that would change and ends with
the packages that would be added and `this host is ready for install`, or stops with the reason why the host
is not ready. `install.yml` makes the same checks first. It refuses systemd before 259, the version this
is tested with, because an older one may ignore part of the sandbox. The first run needs 5 GB free on
`/srv`, which is what 8 instances and 4 uploads at once can take.

`install.yml` needs a shared preview server that is already there. It

- installs Caddy and nftables from Ubuntu's packages, with the packaged Caddy services masked and
  `nftables.service` left disabled. It refuses when apt would upgrade or remove another package.
- adds the instances' user and the deploy account, and copies the scripts to
  `/usr/local/lib/whorlytail-preview/`.
- loads the firewall, moves the shared preview server from port 8711 to 8712, and starts the proxy on
  8711. The Cloudflare tunnel keeps its ingress. The preview API is away for a few seconds.

Production is not touched.

When a step fails, the playbook puts back what was there and names the step. When the playbook itself is
interrupted or killed, a unit that holds the host lock does that, within about a minute:

```sh
journalctl -u 'whorlytail-preview-guard-*'
```

After a loss of power, run the playbook again. It first puts back what was there before.

A host that still has the nginx proxy moves with another playbook, which `install.yml` asks for:

```sh
ansible-playbook migrate-from-nginx.yml --check --diff
ansible-playbook migrate-from-nginx.yml
```

It does the same as `install.yml`, gives each instance a port of the pool, keeps their databases, and
removes nginx if the previous version of this setup added it. When it fails, nginx and the old ports are
back. The comment at its top lists what can be deleted after the move.

To take all of it back:

```sh
ansible-playbook undo.yml
```

`undo.yml` returns the host to what it was before it had any proxy: the shared preview alone, on 8711.
It removes every pull request instance and stored client, the proxy, the firewall, the units, the
scripts, the deploy account with its key, the instances' user and journal, and the packages that
`install.yml` added. ansible-core stays. It does not bring back nginx. For that, run `undo.yml`, and then
`sudo deploy/preview/pr/bootstrap-host.sh install` from a checkout of commit
`c00d84152f7cf09bc57f989bf236394eeebed429`, which starts without instances. `undo.yml` stops at the first
instance it cannot remove, before it changes the shared preview. Disable the Preview pull request
workflow first, because its next run would fail.

### The deploy account

Workflows log in as `whorlytail-preview-deploy`. Its key opens no shell, terminal, file transfer or
port forwarding. sshd runs `ssh-gateway.sh` for every connection, which accepts one line of plain
words and passes it to `preview-host.sh`, the only program that the account may run with `sudo`. It
cannot run the playbooks. That
one knows a fixed list of commands and checks every argument and upload again. All of these files belong
to root, and nothing that the account sends is run as root: a server binary runs only as its preview
user, inside the sandbox above. The fixture scripts run as a user that exists only for that long, and
stored clients are read as the deploy account itself.

The account can change every preview, including the shared one and its accounts. It cannot reach
production.

To let a key in, make a new pair where the key will be kept, and send the host only the public half:

```sh
ansible-playbook authorize.yml -e public_key_file=/absolute/path/of/whorlytail-preview-deploy.pub
```

It replaces the key that was there before, so the same command also changes the key. It refuses a key
that another account of the host already accepts.

### Deploy or remove one by hand

With the `SSH_*` variables described under [Fixture scripts](#fixture-scripts):

```sh
deploy/preview/pr/run-on-host.sh deploy 42 shared
deploy/preview/pr/run-on-host.sh list
deploy/preview/pr/run-on-host.sh remove 42
```

`shared` runs a copy of the shared preview's binary and settings, which may be older than
`master`. To run the binary of a CI artifact instead, as the workflow does, replace `shared`
with the artifact directory and a settings file: `deploy 42 artifact deploy/preview/config.yaml`.
As root on the host, `/usr/local/lib/whorlytail-preview/preview-host.sh` takes the same commands,
without `ssh`.

## What to dispatch

Push does not publish or deploy. These workflows stay available as a manual
fallback.

| Workflow | Environment | Ref | Effect |
| --- | --- | --- | --- |
| [Preview pull request](../../.github/workflows/preview-pr.yml) | `preview` | pull request head after green CI | Same-repo only. Deploys the pull request's own API at `/r/pr-<number>/` and publishes `/r/pr-<number>/app/`. Comments on the pull request. |
| [Close pull request preview](../../.github/workflows/close-pr-preview.yml) | `preview` | closed pull request | Same-repo only. Removes both. |
| [Deploy preview server](../../.github/workflows/deploy-preview.yml) | `preview` | any | Input `mode=deploy` installs the CI arm64 binary for that commit as the shared preview. The commit must have the same host scripts as the last `install.yml`. Input `mode=verify` runs the same seed + cookie check as Verify preview. Does not move the `production` tag. |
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

The `preview` environment is separate from `server`, and its key belongs to another account of the
host. `deploy/server/deploy.sh` is only for production. The names and paths of the shared preview are in
`deploy/preview/pr/layout.sh`, not in variables.

| Variable | Value |
| --- | --- |
| `SSH_HOST` / `SSH_PORT` / `SSH_KNOWN_HOSTS` | The host, as for `server` |
| `SSH_USER` | `whorlytail-preview-deploy` |
| `WHORLYTAIL_SERVER_NAME` | `whorlytail-preview.ailurid.app` |
| `WHORLYTAIL_API_ORIGIN` | `https://whorlytail-api-preview.ailurid.app` |
| `CLOUDFLARE_PAGES_PREVIEW_BRANCH` | `preview` |

Also set `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_PAGES_PROJECT`, and the secrets `SSH_PRIVATE_KEY`, the
[deploy account](#the-deploy-account)'s own key, and `CLOUDFLARE_API_TOKEN` (same Pages permission as
production). Optional secret `DEMO_PASSWORD` is the stable preview login for `demo`.
`SERVER_GLIBC` stays a repository variable, shared with production.

Limit the environment's deployment branches to `master`. Without that limit, a workflow file on any
branch of this repository can ask for these secrets. The automatic workflows run on `master` and keep
working. The dispatched ones then accept only `master`.

The shared preview's settings are in `/etc/whorlytail-preview/server.env` on the host, with the names
from `deploy/server/server.env.template`. A deploy does not change them. When the template gets a new
name, add it there before the next `install.yml`, which refuses without it. To set up a new preview host,
create the user `whorlytail-preview`, install the first server with `deploy/server/deploy.sh` and the
paths in `layout.sh` as an administrator, and then run `install.yml`.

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

Helpers under this directory talk to the preview API or the preview host. On the host they can do
only what the deploy account can.

| Script | What |
| --- | --- |
| `slugify-ref.sh` | Map a git ref name to the `/r/<slug>/` segment. |
| `resolve-pr.sh` | Resolve an open same-repo pull request head to `pr-<number>`. |
| `classify-preview-paths.sh` | Print whether a pull request gets a preview. |
| `classify-server-paths.sh` | Print whether a pull request diff changes the server. |
| `with-ssh.sh` | Run one command with the SSH key in a temporary file. |
| `pr/host/install.yml` | Prepare the host for pull request instances, or update it. |
| `pr/host/authorize.yml` | Let one key in to the deploy account. |
| `pr/host/undo.yml` | Remove all that the other playbooks added. |
| `pr/host/migrate-from-nginx.yml` | Move a host from the nginx proxy to this version, once. |
| `pr/host/roll-back.yml` | Put the host back after an interrupted playbook. `guard.sh` beside it runs this. |
| `pr/run-on-host.sh` | Send one command to the host over SSH: deploy, remove, list, invite, seed, and store or collect built clients. |
| `pr/preview-host.sh` | Run that command on the host, as root. Prints all commands when it gets none. |
| `pr/ssh-gateway.sh` | The only thing that the deploy account's key can start. |
| `pr/remove-closed.sh` | Remove the instances and stored clients of pull requests that are not open. |
| `pr/publish-sites.sh` | Upload the preview site with every stored client. |
| `pr/check-proxy.py` | Run the proxy's config against stand-ins: routes, cookies, streaming, and route changes under load. |
| `pr/check-live.sh` | Run all of it against a disposable machine. CI's pull request previews job runs this, with `check-migration.sh` for the move from nginx. |
| `seed-fixtures.py` | Sign up with `deliverSessionAs: "token"` and load the year-scale demo dataset. Accepts `https://…` or on-host `http://127.0.0.1[:port]`. |
| `seed-demo.sh` | An invite from the host plus local `seed-fixtures.py` against a public API origin. Password on stdin; invite is not printed. |
| `verify-cookie-localhost.py` | Cookie log-in wire proof against loopback (`deliverSessionAs: "cookie"`, `__Host-session`, authenticated `/query`). Password on stdin. |
| `verify-cookie-login.mjs` | Playwright cookie log-in against a live site/API (for agents that can pass Cloudflare). Password on stdin; writes screenshots. |
| `ci-verify.sh` | Idempotent delete of `demo`, on-host seed, loopback cookie proof; writes report + password file for a separate SPA screenshot step. Uses `DEMO_PASSWORD` when set. |
| `pr-comment.sh` | Post or replace the sticky `<!-- whorlytail-preview -->` pull request comment. |
| `check-seed-live.sh` | Start a throwaway local server and run `seed-fixtures.py` against it. CI's core job runs this after the server build. |
| `check.sh` | Local refusals only; no SSH and no network. |

Export `SSH_HOST`, `SSH_USER`, `SSH_PORT`, and the files `SSH_IDENTITY_FILE` and
`SSH_KNOWN_HOSTS_FILE`. Example seed:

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
deploy/preview/pr/run-on-host.sh delete-account demo
```

## Local check

```sh
deploy/preview/check.sh
deploy/site/check.sh
```

CI's site publisher job runs both.
