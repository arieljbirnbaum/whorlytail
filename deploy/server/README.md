# Whorlytail server

`deploy.sh` installs the `whorlytail-server` binary on a host and restarts its service. The host, the account, the paths, and the service name are environment variables. This tree does not contain them. CI reads them from GitHub, and a local run uses the same variables.

```sh
deploy/server/deploy.sh path/to/whorlytail-server SHA256
```

`SHA256` is the checksum CI publishes next to the `whorlytail-server-linux-arm64` artifact (`whorlytail-server.sha256`), 64 lowercase hex digits. The script:

- checks the binary against it locally, and again on the host after copying, and installs nothing on a mismatch;
- stops before installing anything if the accounts database is at a schema older than version 2 and has accounts, because the migration that gives every account a time zone cannot do it for existing ones and the server would not start (`refuse-old-schema-with-accounts.py`);
- keeps the binary it replaces as `<binary>.prev-<first 8 hex digits of its sha256>`, so going back is copying that file over the binary and restarting (the database may need its own backup, which the script does not take);
- does not remove old copies;
- fails, and says how to go back, if the service is not running after the restart.

The SSH user must be able to `sudo` without a password (`sudo -n`). The host key is checked (`StrictHostKeyChecking=yes`) against `SSH_KNOWN_HOSTS_FILE`. A mismatch or an empty known-hosts file installs nothing.

## What CI runs

Pushing the default branch runs the full [CI](../../.github/workflows/ci.yml) suite: tests, lints, the Lean spec, the differential suite, browser runs, the Cabal store and GHCup caches, Lean packages, the npm install, and the arm64 server build with the `whorlytail-server-linux-arm64` upload. A newer master push cancels the previous run. It does not deploy. A pull request that only changes non-code paths (`docs/`, `*.md` at any depth except `core/README.md` and `core/CHANGELOG.md`, `LICENSE`, `.cursor/`, `.vscode/`) skips those heavy jobs; those two core files are Cabal `extra-doc-files` and still count as code. Pushes to master still build and upload the arm64 artifact.

A red run of that push is a failed check or an infrastructure failure: GHCup, Hackage, the Lean cache, npm, the runner, or a `lean-fmt` rebuild when its cache misses. If `core`, `spec`, or `npm ci` fails, that job's cache save is lost. If `server-arm64` fails, it leaves no artifact, so deploy installs nothing until that job is rerun.

[Deploy preview server](../../.github/workflows/deploy-preview.yml) installs a second instance with its own paths and databases. [Preview pull request](../../.github/workflows/preview-pr.yml) deploys that instance when a same-repo pull request changes server paths. See [preview README](../preview/README.md).

[Deploy server](../../.github/workflows/deploy.yml) is `workflow_dispatch` only, and the job runs only when the selected ref is the repository's default branch. It downloads `whorlytail-server-linux-arm64` from the CI run that built that exact commit, checks the binary's glibc symbol versions against the repository variable `SERVER_GLIBC`, and then runs `deploy.sh`. The artifact is kept for 30 days. It installs nothing unless the merged pull request into master that introduced the commit has a successful CI run on its head, and that head's tree is the commit's tree. The run is the newest `pull_request` or `workflow_dispatch` CI run of that head. The deploy gate still reads those two events. A commit with no such pull request installs nothing unless the newest `workflow_dispatch` CI run of that exact commit succeeded; the refusal says to dispatch CI on that commit. A dispatch before the binary exists, or after the artifact has expired, installs nothing. A dispatch of any other branch installs nothing. Pull requests do not deploy.

After `deploy.sh` succeeds, the workflow force-moves the lightweight tag `production` to the deployed commit. `contents: write` belongs to that job alone. CI's push trigger is the master branch, and the other workflows are `workflow_dispatch` only, so the tag push starts no workflow.

The arm64 build runs on the GitHub-hosted runner `ubuntu-26.04-arm`, which is the image that produces `whorlytail-server-linux-arm64`. `SERVER_GLIBC` is the highest glibc version the host that runs the binary provides. The build job reads that repository variable and refuses the artifact when the binary needs a newer glibc. The deploy job checks again before it copies. The deploy job itself runs on `ubuntu-latest`; that runner only opens SSH.

## GitHub configuration

Create a GitHub Environment named `server`. The deploy job uses it, so its variables and secrets are the ones below. The arm64 build does not use that environment (a protection rule on it would then gate every build). `SERVER_GLIBC` is a repository variable for that reason. Do not also set `SERVER_GLIBC` on the environment: in a job that has an environment, an environment variable of the same name hides the repository one, and the build and the deploy would be checking different ceilings.

Nothing in this list is written in the repository. The workflow only names the variables.

| Name | Kind | Where | What |
| --- | --- | --- | --- |
| `SSH_PRIVATE_KEY` | secret | environment `server` | Private key the workflow uses to SSH. The script reads it from a file, mode `0600`, and does not copy it to the host. |
| `SSH_KNOWN_HOSTS` | variable | environment `server` | `known_hosts` lines for `SSH_HOST`. Public host keys, not a credential. |
| `SSH_HOST` | variable | environment `server` | Host the workflow SSHes to. |
| `SSH_USER` | variable | environment `server` | SSH user. Passwordless `sudo`. |
| `SSH_PORT` | variable | environment `server` | SSH port. |
| `SERVICE_USER` | variable | environment `server` | Account the service runs as. The schema check runs as this user. |
| `SERVICE_GROUP` | variable | environment `server` | Group of the app directory, the settings file, and the env file. |
| `SERVICE_NAME` | variable | environment `server` | Name `systemctl` restarts. |
| `APP_DIR` | variable | environment `server` | Directory created mode `0750`, owner root, group `SERVICE_GROUP`. It is the directory of `WHORLYTAIL_CONFIG`. |
| `BIN_DIR` | variable | environment `server` | Directory created the same way. It is the directory of `BINARY_PATH`. |
| `BINARY_PATH` | variable | environment `server` | Installed path of the binary, mode `0755`, owner root. |
| `ENV_DIR` | variable | environment `server` | Directory of `ENV_FILE`. Created mode `0700` only when it is missing; an existing directory keeps its mode. |
| `ENV_FILE` | variable | environment `server` | Server environment file, mode `0640`, group `SERVICE_GROUP`. An existing file keeps its values. Keys that the template has and the file does not are appended. |
| `SYSTEMD_UNIT` | variable | environment `server` | Path the unit file is written to. Its base name is `SERVICE_NAME` or `SERVICE_NAME.service`. |
| `SERVICE_REQUIRES` | variable | environment `server` | systemd `Requires=`. |
| `SERVICE_AFTER` | variable | environment `server` | systemd `After=`. |
| `SERVICE_REQUIRES_MOUNTS` | variable | environment `server` | systemd `RequiresMountsFor=`, absolute paths. |
| `SERVICE_READ_WRITE_PATHS` | variable | environment `server` | systemd `ReadWritePaths=`, absolute paths. |
| `WHORLYTAIL_PORT` | variable | environment `server` | Port in the env file. The server binds `127.0.0.1`. |
| `WHORLYTAIL_ACCOUNTS_DB` | variable | environment `server` | Accounts database path. The schema check opens it when the file exists, and the env file names it. |
| `WHORLYTAIL_TENANTS_DIR` | variable | environment `server` | Tenants directory, created mode `0750`, owner `SERVICE_USER`. |
| `WHORLYTAIL_SERVER_NAME` | variable | environment `server` | Name that is part of every entity URI. The site publisher and the web client workflow write the same value into `serverName`. |
| `WHORLYTAIL_API_ORIGIN` | variable | environment `server` | Browser origin of the API (`https://` host, optional port, no path). The site publisher and the web client workflow write it into `apiOrigin`. The server deploy does not read it. Not a credential. |
| `WHORLYTAIL_ALLOWED_ORIGIN` | variable | environment `server` | Browser origins allowed to call the API. Exact, never `*`. One origin, or several separated by commas with no spaces (for example the production site and the preview site). |
| `WHORLYTAIL_CONFIG` | variable | environment `server` | Installed path of `config.yaml`, mode `0640`, group `SERVICE_GROUP`. |
| `WHORLYTAIL_CONFIG_SOURCE` | optional env | deploy runner | Path of the committed settings file `deploy.sh` copies to `WHORLYTAIL_CONFIG`. Defaults to `deploy/server/config.yaml`. Preview sets this to `deploy/preview/config.yaml`. |
| `SERVER_GLIBC` | variable | repository | Highest glibc version the host provides, such as a dotted version. Not an environment variable. |

`config.yaml` is the server's settings (session lifetimes, rate limits, password-hashing bounds, mail). It is committed, it holds nothing secret, and it is replaced on every deploy. A setting that differs on the host belongs in that file. See `docs/design/sessions.md`, `docs/design/login-hardening.md`, and `docs/design/password-reset.md`.

Outbound mail for verified-email password reset uses Cloudflare Email Sending on `*.ailurid.app`. Ops must onboard the sending domain in Cloudflare DNS. Production `config.yaml` uses `mail.delivery.kind: smtp`; without a password the server refuses to start.

`WHORLYTAIL_SMTP_PASSWORD` is **host-only**: set it once in `/etc/whorlytail/server.env` (or whatever `ENV_FILE` names) on bluepine. It is intentionally **not** a GitHub Actions secret and is **not** passed through `deploy.yml`. `deploy.sh` keeps an existing env file and only appends keys that the template gained; it never overwrites a password already on the host. The unit template allows outbound DNS and SMTP (no `IPAddressDeny`); inbound stays loopback-bound behind cloudflared.

Preview installs `deploy/preview/config.yaml` (`delivery.kind: log`, `appOrigin: https://whorlytail-preview.ailurid.app`) so it needs no SMTP password and never emits production links.

## Migrations

`deploy.sh` does not migrate and does not take a database backup. Copying the previous binary back does not undo a migration that has committed. A binary older than the database refuses to start (`SchemaNewerThanServer`).

The accounts database is migrated when the server opens it at startup (`Whorlytail.Accounts.Db.openAccountsDb`), in one transaction, from `PRAGMA user_version` up through the versions the server knows. A newer database is refused.

1. Accounts, invites, sessions, and plans, created if they are not already there.
2. Accounts are rebuilt so every account has a time zone, which is not null and has no column default. This runs only while there are no accounts. If there are accounts, the server stops with `AccountsWithoutTimeZone`. Plans gain a nullable time zone.
3. Sessions gain `created_at` and `last_seen` as whole seconds since the epoch. A session from before has its old start time copied into both. An index on `account_id` is added.
4. Accounts gain `revision` (existing accounts are revision 0) and the `command_receipts` table is created.

Before anything is installed, if the accounts file exists, `refuse-old-schema-with-accounts.py` runs as `SERVICE_USER`. It refuses the deploy when the schema version is below 2 and the database has accounts, which is the case version 2 cannot take over. Versions after that run when the new process opens the database.

A plan database is migrated when that plan is opened (`Whorlytail.Tenant.Db.withPlanDb`), not during deploy:

1. Append-only `command_log`.
2. `snapshots`.
3. The snapshot column `plan` is renamed to `backlog`.
4. `command_log` gains an optional `idempotency_key` with a unique index.

## Resetting a password

`whorlytail-server reset-password USERNAME` sets a new password for an account that cannot log in. The service may keep running. The new password is read from the process's stdin (never from arguments). Root reads the env file, then `runuser` runs the binary as the service user. Use `ssh -t` so the remote gets a terminal and prompts for the password; do not put the password in the ssh command string.

```sh
ssh -t -p "$SSH_PORT" -i "$SSH_IDENTITY_FILE" \
  -o "UserKnownHostsFile=$SSH_KNOWN_HOSTS_FILE" -o StrictHostKeyChecking=yes \
  "$SSH_USER@$SSH_HOST" \
  "sudo -n bash -c 'set -a; . \"$ENV_FILE\"; set +a; exec runuser -u \"$SERVICE_USER\" -- \"$BINARY_PATH\" reset-password USERNAME'"
```

The variables are the ones in the table, set in the shell that runs this. It stores the hashed password and ends every session of that account. An unknown name, or a password outside the 8–255 code-point rule, is refused with a non-zero exit. The password is not written to the log.

## Deleting an account

`whorlytail-server delete-account USERNAME --confirm` deletes an account for good. The service may keep running. Root reads the env file, then `runuser` runs the binary as the service user:

```sh
ssh -p "$SSH_PORT" -i "$SSH_IDENTITY_FILE" \
  -o "UserKnownHostsFile=$SSH_KNOWN_HOSTS_FILE" -o StrictHostKeyChecking=yes \
  "$SSH_USER@$SSH_HOST" \
  "sudo -n bash -c 'set -a; . \"$ENV_FILE\"; set +a; exec runuser -u \"$SERVICE_USER\" -- \"$BINARY_PATH\" delete-account USERNAME --confirm'"
```

The variables are the ones in the table, set in the shell that runs this. It removes the account, its sessions, its plans, and the invites it redeemed, and its plan databases. The rows and the move of the plan databases happen in one transaction; the moved databases are erased after the commit. Without `--confirm` it only explains itself. An unknown name is refused with a non-zero exit. If erasing fails after the commit it says where the data is and exits non-zero, and the data is removed by hand.

## Publishing the port

The server listens on loopback. Putting it on the network is a reverse proxy on the host, and this deploy does not install one.

`cloudflared.service.template` is one way to run a remotely managed Cloudflare tunnel: the token stays in a root-only file named by `@TUNNEL_TOKEN_PATH@`, systemd passes it as a credential, and it is never in the unit, the environment, or `ps`. The server deploy does not fill or install that template, and CI has no tunnel-token secret. Substitute `@TUNNEL_DESCRIPTION@`, `@TUNNEL_TOKEN_PATH@`, `@TUNNEL_METRICS_ADDRESS@`, and `@SERVICE_NAME@` from your own configuration before installing it. The token is not a value for this repository or for the `server` environment.

## Checking the variables locally

Export the variables in the table (with `SSH_IDENTITY_FILE` and `SSH_KNOWN_HOSTS_FILE` pointing at files) and run `deploy.sh` with the binary and the published checksum. The same checks run as in CI.
