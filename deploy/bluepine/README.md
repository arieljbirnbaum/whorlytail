# whorlytail-server on bluepine

## Public access: Cloudflare Tunnel on its own API host

```
https://whorlytail.ailurid.app        the site            → Cloudflare Pages (project "whorlytail")
https://whorlytail-api.ailurid.app    POST /rpc, /query  → Cloudflare Tunnel "bluepine-whorlytail"
                                                              → cloudflared-whorlytail.service on bluepine
                                                              → whorlytail-server, http://127.0.0.1:8710
```

The site and the API are two hosts, so the browser treats the API as another
origin and the server answers CORS for the site's origin (see below).
cloudflared only makes outbound connections; nothing listens publicly on
bluepine and the firewall is untouched. whorlytail-server still binds
127.0.0.1 only.

| Piece | Where | What |
| --- | --- | --- |
| Tunnel `bluepine-whorlytail` | Cloudflare account, remotely managed | id `259b7677-873c-4d8a-88e0-3504ea491da7`; ingress `whorlytail-api.ailurid.app` → `http://127.0.0.1:8710`, everything else 404 |
| DNS | zone `ailurid.app` | `whorlytail-api.ailurid.app` CNAME `<tunnel id>.cfargotunnel.com`, proxied |
| Site | Cloudflare Pages | `whorlytail.ailurid.app`, untouched by any of this |
| Unit | `cloudflared-whorlytail.service` | runs `cloudflared tunnel run --token-file …` |

The tunnel is remotely managed, so the ingress rules live in Cloudflare (edit
them in the Zero Trust dashboard under Networks → Tunnels), not on bluepine.
cloudflared comes from Cloudflare's apt repository (`cloudflared` package,
`/etc/apt/sources.list.d/cloudflared.list`); the unit passes `--no-autoupdate`
because apt owns the binary.

### Why the API host is one label under the zone

`whorlytail-api.ailurid.app` rather than `api.whorlytail.ailurid.app`: Cloudflare's
free Universal SSL certificate covers `ailurid.app` and `*.ailurid.app`, and a
wildcard matches exactly one label. A two-label name such as
`api.whorlytail.ailurid.app` would have no valid certificate (an advanced
certificate is a paid feature). `whorlytail.ailurid.app` itself works because
Pages issues its own certificate for the custom domain it serves.

### CORS

The site (`https://whorlytail.ailurid.app`) calls the API cross-origin, so
whorlytail-server answers CORS itself (`Whorlytail.Api.Cors`, on
`review/backend-types`). It is configured with one origin,
`WHORLYTAIL_ALLOWED_ORIGIN` in `/etc/whorlytail/server.env` (required; there is
no default and no wildcard):

- A request whose `Origin` is exactly that origin gets
  `Access-Control-Allow-Origin: <that origin>`. Every response also carries
  `Vary: Origin`. Other origins get no `Access-Control-Allow-Origin`.
- `OPTIONS /rpc` and `OPTIONS /query` are answered with 204 and no
  authentication. For the allowed origin they carry
  `Access-Control-Allow-Methods: POST`,
  `Access-Control-Allow-Headers: Content-Type, Authorization` and
  `Access-Control-Max-Age: 7200`.
- Typed JSON errors (401, 404, 405, 413 …) carry the same headers, so the
  frontend can read them.
- Responses to the allowed origin also carry `Access-Control-Expose-Headers: Retry-After`, so
  the site can read how long a 429 or 503 asks it to wait.
- Responses to the allowed origin carry `Access-Control-Allow-Credentials: true`, so the site can
  use the session cookie (`fetch(..., {credentials: 'include'})`). The origin is always exact, never
  `*`; no other origin gets the header. Bearer tokens in `Authorization` keep working for clients that
  are not browsers. See `docs/design/cookie-sessions.md`.

### Deploying a build

```sh
deploy/bluepine/deploy.sh path/to/whorlytail-server SHA256
```

`SHA256` is the checksum CI publishes next to the `whorlytail-server-linux-arm64` artifact (`whorlytail-server.sha256`). The script:

- checks the binary against it here, and again on bluepine after copying, and installs nothing on a mismatch;
- stops before installing anything if the accounts database is at a schema older than version 2 and has accounts, because the
  migration that gives every account a time zone cannot do it for existing ones and the server would not start
  (`refuse-old-schema-with-accounts.py`; decide what happens to those accounts first);
- keeps the binary it replaces as `/srv/whorlytail/app/bin/whorlytail-server.prev-<first 8 digits of its sha256>`, so going back is copying that file over
  `whorlytail-server` and restarting (the database may need its own backup, which the script does not take; see
  `/srv/whorlytail/data/backups`). Old copies are not removed;
- fails, and says how to go back, if the service is not running after the restart.

### Settings file

`config.yaml` holds the settings that are safe to commit: the session lifetimes (see
`docs/design/sessions.md`), the rate limits and the bound on concurrent password hashing (see
`docs/design/login-hardening.md`, which also has a proposed Cloudflare rule that is not applied). `deploy.sh` installs it as `/srv/whorlytail/app/config.yaml`, owner
`root:whorlytail`, mode `0640`, next to the binary: the service may read it and not change it. It is
replaced on every deploy, since the repo's copy is the live one; a setting that differs on the host
belongs in the repo. `WHORLYTAIL_CONFIG` in `server.env` names it. The server checks the whole file
at startup and refuses to start on any problem, so a bad edit shows up as a failed restart and not as
a surprise later. Secrets never go in this file.

### Deleting an account

`whorlytail-server delete-account USERNAME --confirm` deletes an account for good, on bluepine (the service may keep
running). The service user cannot read `/etc/whorlytail/server.env`: the directory is `root:root` mode `0700`, and the file
is `root:whorlytail` mode `0640`. Root reads the file, then `runuser` runs the binary as `whorlytail` so file ownership stays
right:

```sh
ssh bluepine "sudo bash -c 'set -a; . /etc/whorlytail/server.env; set +a; exec runuser -u whorlytail -- /srv/whorlytail/app/bin/whorlytail-server delete-account USERNAME --confirm'"
```

It removes the account, its sessions, its plans and the invites it redeemed (an invite does not record who issued it), and its
plan databases (`tenants/<account id>/`). The rows and the move of the plan databases to `tenants/deleted-<account id>` happen in one
transaction; the moved databases are erased after the commit. Without `--confirm` it only explains itself, and an unknown name is
refused with a non-zero exit. If erasing fails after the commit it says where the data is and exits non-zero, and the data is
removed by hand. Nothing is kept: there is no way back except the backups in `/srv/whorlytail/data/backups`.

### The tunnel token

The token is a credential: anyone holding it can run a connector for the
tunnel. It is never in the repo, the unit, the environment or `ps`.

- It is stored at `/etc/cloudflared/bluepine-whorlytail.token`, owner root,
  mode `0600`, in a root-only `0700` directory.
- The unit has `LoadCredential=tunnel-token:/etc/cloudflared/bluepine-whorlytail.token`
  and runs as a `DynamicUser`. systemd hands the file to the process under
  `/run/credentials/cloudflared-whorlytail.service/` (`%d`), readable only by
  that service, and cloudflared reads it with `--token-file`.

Provisioning (or rotating) the token, from a machine that can `ssh bluepine`
and has the token in a file `token` (fetch it from the Cloudflare API
`GET /accounts/<account>/cfd_tunnel/<tunnel id>/token`, straight into the file;
do not paste it into a terminal or chat):

```sh
ssh bluepine 'sudo install -d -o root -g root -m 0700 /etc/cloudflared &&
  sudo sh -c "umask 077; cat > /etc/cloudflared/bluepine-whorlytail.token"' < token
shred -u token

scp deploy/bluepine/cloudflared-whorlytail.service bluepine:/tmp/
ssh bluepine 'sudo install -o root -g root -m 0644 /tmp/cloudflared-whorlytail.service \
    /etc/systemd/system/ &&
  rm /tmp/cloudflared-whorlytail.service &&
  sudo systemctl daemon-reload &&
  sudo systemctl enable cloudflared-whorlytail.service &&
  sudo systemctl restart cloudflared-whorlytail.service'
```

To revoke a leaked token, rotate the tunnel's secret in Cloudflare (or delete and
recreate the tunnel), then provision the new token as above.

### Checking it

```sh
ssh bluepine systemctl is-active cloudflared-whorlytail whorlytail-server
ssh bluepine sudo journalctl -u cloudflared-whorlytail -n 20   # "Registered tunnel connection"

# preflight: 204 with Allow-Origin, Allow-Methods, Allow-Headers and Max-Age: 7200
curl -si -X OPTIONS https://whorlytail-api.ailurid.app/query \
  -H 'Origin: https://whorlytail.ailurid.app' -H 'Access-Control-Request-Method: POST'

# no token: our server's JSON, 401, with Access-Control-Allow-Origin
curl -si -X POST https://whorlytail-api.ailurid.app/query \
  -H 'Origin: https://whorlytail.ailurid.app' -H 'content-type: application/json' \
  -d '{"plans":{"query":"listPlans"}}'

# a foreign Origin gets no Access-Control-Allow-Origin
curl -si -X POST https://whorlytail-api.ailurid.app/query -H 'Origin: https://evil.example' -d '{}'

curl -s -o /dev/null -w '%{http_code}\n' https://whorlytail.ailurid.app/   # 200, the static site
```

### History

The first setup routed `whorlytail.ailurid.app/rpc*` and `/query*` through a
Worker to a tunnel hostname so the API shared the site's origin. It was replaced
by the dedicated API host with CORS; see the git history of this directory for
the Worker.
