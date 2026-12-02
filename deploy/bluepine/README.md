# whorlytail-server on bluepine

## Public access: Cloudflare Tunnel + Worker

```
browser ── https://whorlytail.ailurid.app/rpc | /query
             │  Cloudflare edge: Worker route "whorlytail-api-proxy"
             ▼
           https://origin.whorlytail.ailurid.app   (proxied CNAME → tunnel)
             │  Cloudflare Tunnel "bluepine-whorlytail"
             ▼
           cloudflared-whorlytail.service on bluepine ── http://127.0.0.1:8710
                                                          whorlytail-server
```

Everything else on `whorlytail.ailurid.app` (the static site) stays on
Cloudflare Pages, project `whorlytail`. Only `/rpc*` and `/query*` go to the
Worker, so the browser sees one origin and no CORS is needed.

cloudflared only makes outbound connections; nothing listens publicly on
bluepine and the firewall is untouched. whorlytail-server still binds
127.0.0.1 only.

| Piece | Where | What |
| --- | --- | --- |
| Tunnel `bluepine-whorlytail` | Cloudflare account, remotely managed | id `259b7677-873c-4d8a-88e0-3504ea491da7`; ingress `origin.whorlytail.ailurid.app` → `http://127.0.0.1:8710`, everything else 404 |
| DNS | zone `ailurid.app` | `origin.whorlytail.ailurid.app` CNAME `<tunnel id>.cfargotunnel.com`, proxied |
| Worker `whorlytail-api-proxy` | `deploy/cloudflare/api-proxy/` | rewrites the host to the origin hostname and forwards the request unchanged; routes `whorlytail.ailurid.app/rpc*` and `/query*` |
| Unit | `cloudflared-whorlytail.service` | runs `cloudflared tunnel run --token-file …` |

The tunnel is remotely managed, so the ingress rules live in Cloudflare (edit
them in the Zero Trust dashboard under Networks → Tunnels), not on bluepine.
cloudflared comes from Cloudflare's apt repository (`cloudflared` package,
`/etc/apt/sources.list.d/cloudflared.list`); the unit passes `--no-autoupdate`
because apt owns the binary.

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

curl -s -w ' %{http_code}\n' -X POST -H 'content-type: application/json' \
  -d '{"plans":{"query":"list"}}' https://whorlytail.ailurid.app/query
# → our server's JSON error, 401 without a bearer token
curl -s -o /dev/null -w '%{http_code}\n' https://whorlytail.ailurid.app/   # 200, the static site
```

### The Worker

`deploy/cloudflare/api-proxy/worker.js` has no secrets and no bindings. Deploy it
with `npx wrangler deploy` from that directory (the `wrangler.toml` there
carries the two routes), or upload it in the dashboard.

### Known caveat: the origin hostname

`origin.whorlytail.ailurid.app` is a public, proxied name that reaches
whorlytail-server directly. Today a browser or curl cannot complete TLS to it
(the free Universal certificate covers `ailurid.app` and `*.ailurid.app`, not a
second-level name), but the Worker can, so do not rely on that. Anything
sensitive must be enforced by the server itself (it authenticates every request
except sign-up and login). If the origin name should accept only traffic that
came through the Worker, have the Worker add a shared-secret header that the
server (or a tunnel-side check) verifies.
