#!/usr/bin/env bash
# Prepare the preview host for pull request instances. Run as root, from a checkout:
#   sudo deploy/preview/pr/bootstrap-host.sh check
#   sudo deploy/preview/pr/bootstrap-host.sh install
#   sudo deploy/preview/pr/bootstrap-host.sh undo
# check changes nothing and prints what install would do.
# install puts a loopback proxy on the port the Cloudflare tunnel already uses, and moves the
# shared preview server behind it. Run it again to bring a changed proxy config or unit from
# this directory to the host. When it fails or is interrupted, it puts back what was running.
# undo removes every pull request instance and all that install added.
# The production service and its files are never touched.
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
# shellcheck source-path=SCRIPTDIR source=layout.sh
. "$here/layout.sh"

nginx_binary=/usr/sbin/nginx
nft_binary=/usr/sbin/nft
installed_packages=$proxy_dir/installed-packages
answer_attempts=60
# The one that this is tested with. An older one may ignore part of the instances' sandbox.
needed_systemd=259

usage() {
  echo "usage: bootstrap-host.sh check | install | undo" >&2
  exit 2
}

say() {
  echo "bootstrap-host.sh: $1" >&2
}

fail() {
  say "$1"
  exit 1
}

answers_on() {
  local port=$1
  local status
  for _ in $(seq 1 "$answer_attempts"); do
    status=$(curl -s -o /dev/null -w '%{http_code}' --max-time 2 -X OPTIONS "http://127.0.0.1:$port/rpc" || true)
    case $status in
      200|204) return 0 ;;
    esac
    sleep 0.5
  done
  return 1
}

shared_port_now() {
  sed -n 's/^WHORLYTAIL_PORT=//p' "$shared_env"
}

# systemd refuses to start a unit that was started often in a few seconds, which must not keep
# this script from putting one back.
restart_unit() {
  systemctl reset-failed "$1" 2>/dev/null || true
  systemctl restart "$1"
}

set_shared_port() {
  sed -i "s/^WHORLYTAIL_PORT=.*/WHORLYTAIL_PORT=$1/" "$shared_env"
  restart_unit "$shared_service"
}

listeners_on() {
  ss -Hltn "sport = :$1"
}

systemd_version() {
  systemctl --version | sed -n '1s/^systemd \([0-9]*\).*/\1/p'
}

missing_packages() {
  [ -x "$nginx_binary" ] || echo nginx
  [ -x "$nft_binary" ] || echo nftables
  command -v curl >/dev/null || echo curl
}

apt_install() {
  apt-get install --no-install-recommends --no-upgrade "$@"
}

# Prints the packages apt would add. Refuses when it would also upgrade or remove one, because
# other services on this host may depend on it.
packages_to_add() {
  local plan
  plan=$(apt_install --simulate "$@") || return 1
  if grep -Eq '^(Remv |Inst [^ ]+ \[)' <<<"$plan"; then
    grep -E '^(Remv |Inst [^ ]+ \[)' <<<"$plan" >&2
    say "installing $* would upgrade or remove the packages above; do that separately first"
    return 1
  fi
  sed -n 's/^Inst \([^ ]*\) .*/\1/p' <<<"$plan"
}

# Asks the kernel to accept the firewall rules without loading them. The instances' user may not
# exist yet, so another one stands in for it.
accepts_firewall() {
  sed "s/\"$instance_user\"/\"$preview_user\"/" "$here/firewall.nft" | "$nft_binary" --check --file -
}

# Room for every slot: the databases, the binary and the built client.
require_disk_space() {
  local available
  local needed=$((instance_limit * (data_limit_bytes + 2 * upload_limit_bytes)))
  available=$(df --output=avail --block-size=1 "$preview_root" | tail -n 1)
  [ "$available" -ge "$needed" ] ||
    fail "$preview_root has $((available / 1024 / 1024)) MB free, but $instance_limit instances can take $((needed / 1024 / 1024)) MB"
}

require_ready_host() {
  local current_port
  local tool
  id "$preview_user" >/dev/null 2>&1 || fail "user $preview_user does not exist; deploy the shared preview server first"
  [ -f "$shared_env" ] || fail "$shared_env is missing; deploy the shared preview server first"
  current_port=$(shared_port_now)
  case $current_port in
    "$public_port")
      systemctl is-active --quiet "$shared_service" || fail "$shared_service is not running"
      [ -z "$(listeners_on "$shared_port")" ] || fail "port $shared_port is already in use"
      ;;
    # An install that was cut off, for example by a power failure, may have left it stopped.
    "$shared_port") ;;
    *) fail "$shared_env has port '$current_port', not $public_port or $shared_port" ;;
  esac
  if [ ! -x "$nginx_binary" ] && command -v nginx >/dev/null; then
    fail "nginx is at $(command -v nginx), but the proxy unit needs $nginx_binary"
  fi
  for tool in mkfs.ext4 fallocate; do
    command -v "$tool" >/dev/null || fail "$tool is missing; the databases of each instance need it"
  done
  [ "$(systemd_version)" -ge "$needed_systemd" ] ||
    fail "systemd is $(systemd_version), but the instance unit needs $needed_systemd; an older one may ignore part of its sandbox"
  # A host that has instances already gave them their space.
  [ -d "$instances_dir" ] || require_disk_space
}

check_host() {
  local -a missing
  local added
  require_ready_host
  mapfile -t missing < <(missing_packages)
  echo "shared preview: $(systemctl is-active "$shared_service" || true) on port $(shared_port_now)"
  echo "proxy: $(systemctl is-active "$proxy_service" || true)"
  echo "firewall: $(systemctl is-active "$firewall_timer" || true)"
  echo "user $instance_user: $(id "$instance_user" 2>/dev/null || echo "install will add it")"
  echo "nginx.service: $(systemctl is-active nginx.service || true), $(systemctl is-enabled nginx.service 2>/dev/null || true)"
  echo "systemd: $(systemctl --version | sed -n 1p)"
  echo "memory:"
  free -h
  echo "disk:"
  df -h / "$preview_root"
  if [ "${#missing[@]}" -gt 0 ]; then
    added=$(packages_to_add "${missing[@]}")
    echo "packages to install, by apt's current lists:"
    echo "$added"
  else
    echo "packages to install: none"
  fi
  if [ -x "$nft_binary" ]; then
    accepts_firewall || fail "the kernel refuses firewall.nft"
  else
    echo "the firewall rules can only be checked once nftables is installed; install does that before it changes a server"
  fi
  echo "this host is ready for install"
}

install_packages() {
  local -a missing
  local added
  mapfile -t missing < <(missing_packages)
  [ "${#missing[@]}" -gt 0 ] || return 0
  apt-get update
  added=$(packages_to_add "${missing[@]}")
  if [ ! -x "$nginx_binary" ] && [ "$(systemctl is-enabled nginx.service 2>/dev/null || true)" != "masked" ]; then
    # The package would start its own server on port 80. Only the proxy unit runs nginx here.
    masked_nginx=true
    systemctl mask --quiet nginx.service
  fi
  echo "$added" >>"$installed_packages"
  # needrestart would restart other services whose libraries it finds outdated.
  NEEDRESTART_SUSPEND=1 DEBIAN_FRONTEND=noninteractive apt_install -y "${missing[@]}"
  [ -x "$nginx_binary" ] || fail "the nginx package did not install $nginx_binary"
  [ -x "$nft_binary" ] || fail "the nftables package did not install $nft_binary"
  masked_nginx=false
}

return_shared_preview() {
  systemctl disable --quiet --now "$proxy_service"
  set_shared_port "$public_port"
  if answers_on "$public_port"; then
    say "the shared preview is back on port $public_port, without the proxy"
  else
    say "the shared preview does not answer on port $public_port either; look at journalctl -u $shared_service"
  fi
}

restore_previous_proxy() {
  local file
  for file in "${host_files[@]}"; do
    cp -p "$scratch/previous/${file##*/}" "$file"
  done
  systemctl daemon-reload
  load_firewall
  restart_unit "$proxy_service"
  if answers_on "$public_port"; then
    say "the previous proxy config and units are running again"
  else
    return_shared_preview
  fi
}

# Runs however the install ends. $recovery names what has to be put back at that moment.
finish_install() {
  local status=$?
  trap '' HUP INT TERM
  set +e
  if [ "$masked_nginx" = "true" ] && [ ! -x "$nginx_binary" ]; then
    systemctl unmask --quiet nginx.service
  fi
  if [ "$recovery" != "none" ]; then
    "$recovery"
  fi
  rm -rf "$scratch"
  exit "$status"
}

install_host() {
  local file
  require_ready_host
  masked_nginx=false
  recovery=none
  scratch=$(mktemp -d)
  trap finish_install EXIT

  install -d -o root -g root -m 0755 "$proxy_dir" "$routes_dir"
  install_packages

  # Checked in a scratch directory, before anything that is running changes.
  sed "s,/run/whorlytail-preview-proxy,$scratch," "$here/nginx.conf" >"$scratch/nginx.conf"
  "$nginx_binary" -t -q -e stderr -c "$scratch/nginx.conf" ||
    fail "nginx refuses nginx.conf; the preview servers were not changed"
  accepts_firewall || fail "the kernel refuses firewall.nft; the preview servers were not changed"

  if systemctl is-active --quiet "$proxy_service" && [ "$(shared_port_now)" = "$shared_port" ]; then
    mkdir "$scratch/previous"
    cp -p "${host_files[@]}" "$scratch/previous/"
    recovery=restore_previous_proxy
  else
    recovery=return_shared_preview
  fi

  id "$instance_user" >/dev/null 2>&1 ||
    useradd --system --user-group --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin "$instance_user"
  for file in "${host_files[@]}"; do
    install -o root -g root -m 0644 "$here/${file##*/}" "$file"
  done
  install -d -o root -g "$instance_user" -m 0750 "$instances_dir"
  install -d -o root -g root -m 0700 "$instance_env_dir" "$sites_dir"
  systemctl daemon-reload
  load_firewall || fail "$firewall_service did not load the rules"
  systemctl enable --quiet --now "$firewall_timer"
  systemctl try-restart "systemd-journald@$journal_namespace.service"

  if [ "$(shared_port_now)" = "$public_port" ]; then
    set_shared_port "$shared_port"
  elif ! systemctl is-active --quiet "$shared_service"; then
    restart_unit "$shared_service"
  fi
  answers_on "$shared_port" || fail "$shared_service did not answer on port $shared_port"
  systemctl enable --quiet "$proxy_service"
  restart_unit "$proxy_service" || fail "$proxy_service did not start"
  answers_on "$public_port" || fail "$proxy_service did not reach the shared preview"
  recovery=none

  echo "proxy on 127.0.0.1:$public_port, shared preview on 127.0.0.1:$shared_port, pull requests under $instances_dir"
}

remove_packages() {
  local -a packages
  [ -s "$installed_packages" ] || return 0
  mapfile -t packages < <(sort -u "$installed_packages")
  # dpkg refuses a package that something installed later depends on. apt would remove both.
  DEBIAN_FRONTEND=noninteractive dpkg --purge "${packages[@]}" ||
    say "some of these packages stay, because others need them: ${packages[*]}"
  if [ ! -x "$nginx_binary" ]; then
    systemctl unmask --quiet nginx.service
  fi
}

# systemd starts these when the first instance runs, and leaves them and the logs behind.
remove_journal() {
  systemctl stop "systemd-journald@$journal_namespace.socket" \
    "systemd-journald-varlink@$journal_namespace.socket" "systemd-journald@$journal_namespace.service"
  rm -rf /var/log/journal/*."$journal_namespace" /run/log/journal/*."$journal_namespace"
}

undo_host() {
  local pr_number
  local left
  # Takes the lock itself, once for each pull request.
  for pr_number in $(bash "$here/instance-on-host.sh" list); do
    bash "$here/instance-on-host.sh" remove "$pr_number" ||
      fail "pull request $pr_number could not be removed; the proxy and the shared preview were not changed"
  done
  take_host_lock
  left=$(instances_in "$instance_env_dir")
  [ -z "$left" ] || fail "pull request $left was deployed meanwhile; stop the preview workflow and run this again"

  if [ -e "$unit_dir/$proxy_service" ]; then
    systemctl disable --quiet --now "$proxy_service"
  fi
  if [ "$(shared_port_now)" != "$public_port" ]; then
    set_shared_port "$public_port"
  fi
  answers_on "$public_port" || fail "the shared preview does not answer on port $public_port; look at journalctl -u $shared_service"

  if [ -e "$unit_dir/$firewall_timer" ]; then
    systemctl disable --quiet --now "$firewall_timer"
  fi
  if [ -x "$nft_binary" ] && "$nft_binary" list table inet "$firewall_table" >/dev/null 2>&1; then
    "$nft_binary" delete table inet "$firewall_table"
  fi
  remove_journal
  rm -f "${host_files[@]}"
  systemctl daemon-reload
  rm -rf "$instances_dir" "$instance_env_dir" "$sites_dir"
  if id "$instance_user" >/dev/null 2>&1; then
    userdel "$instance_user"
  fi
  remove_packages
  rm -rf "$proxy_dir"
  echo "shared preview on 127.0.0.1:$public_port, without the proxy and the pull requests"
}

[ "$#" -eq 1 ] || usage
[ "$(id -u)" -eq 0 ] || fail "run this as root on the preview host"
case $1 in
  check) check_host ;;
  install)
    take_host_lock
    install_host
    ;;
  undo) undo_host ;;
  *) usage ;;
esac
