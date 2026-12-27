#!/usr/bin/env bash
# Prepare the preview host for pull request instances. Run as root, from a checkout:
#   sudo deploy/preview/pr/bootstrap-host.sh
# Puts a loopback proxy on the port the Cloudflare tunnel already uses, and moves the shared
# preview server behind it. Safe to run again, which is also how a changed proxy config or unit
# in this directory reaches the host. The production service and its files are never touched.
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
# shellcheck source-path=SCRIPTDIR source=layout.sh
. "$here/layout.sh"

fail() {
  echo "bootstrap-host.sh: $1" >&2
  exit 1
}

answers_on() {
  local port=$1
  local status
  for _ in $(seq 1 60); do
    status=$(curl -s -o /dev/null -w '%{http_code}' --max-time 2 -X OPTIONS "http://127.0.0.1:$port/rpc" || true)
    case $status in
      000|502) sleep 0.5 ;;
      *) return 0 ;;
    esac
  done
  return 1
}

set_shared_port() {
  sed -i "s/^WHORLYTAIL_PORT=.*/WHORLYTAIL_PORT=$1/" "$shared_env"
  systemctl restart "$shared_service"
}

return_shared_preview() {
  systemctl disable --quiet --now "$proxy_service" || true
  set_shared_port "$public_port"
  answers_on "$public_port" || fail "$1; the shared preview does not answer on port $public_port either"
  fail "$1; the shared preview is back on port $public_port"
}

[ "$(id -u)" -eq 0 ] || fail "run this as root on the preview host"
id "$preview_user" >/dev/null 2>&1 || fail "user $preview_user does not exist; deploy the shared preview server first"
[ -f "$shared_env" ] || fail "$shared_env is missing; deploy the shared preview server first"
systemctl is-active --quiet "$shared_service" || fail "$shared_service is not running"
current_port=$(sed -n 's/^WHORLYTAIL_PORT=//p' "$shared_env")
case $current_port in
  "$public_port")
    [ -z "$(ss -Hltn "sport = :$shared_port")" ] || fail "port $shared_port is already in use"
    ;;
  "$shared_port") ;;
  *) fail "$shared_env has port '$current_port', not $public_port or $shared_port" ;;
esac

if ! command -v nginx >/dev/null; then
  # The package would start its own server on port 80. Only the proxy unit runs nginx here.
  systemctl mask --quiet nginx.service
  apt-get update
  DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends nginx
fi
command -v curl >/dev/null || DEBIAN_FRONTEND=noninteractive apt-get install -y curl

# Checked in a scratch directory, before anything that is running changes.
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT
sed "s,/run/whorlytail-preview-proxy,$scratch," "$here/nginx.conf" >"$scratch/nginx.conf"
nginx -t -q -e stderr -c "$scratch/nginx.conf" || fail "nginx refuses nginx.conf; nothing was changed"

install -d -o root -g root -m 0755 "$proxy_dir" "$routes_dir"
install -o root -g root -m 0644 "$here/nginx.conf" "$here/pull-request-route.conf" "$proxy_dir/"
install -o root -g root -m 0644 "$here/$proxy_service" "$here/$instance_unit" /etc/systemd/system/
install -d -o root -g "$preview_user" -m 0750 "$instances_dir"
install -d -o root -g root -m 0700 "$instance_env_dir" "$sites_dir"
systemctl daemon-reload

if [ "$current_port" = "$public_port" ]; then
  set_shared_port "$shared_port"
  answers_on "$shared_port" || return_shared_preview "$shared_service did not answer on port $shared_port"
fi
systemctl enable --quiet "$proxy_service"
systemctl restart "$proxy_service" || return_shared_preview "$proxy_service did not start"
answers_on "$public_port" || return_shared_preview "$proxy_service did not reach the shared preview"

echo "proxy on 127.0.0.1:$public_port, shared preview on 127.0.0.1:$shared_port, pull requests under $instances_dir"
