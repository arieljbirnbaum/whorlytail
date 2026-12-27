#!/usr/bin/env bash
# Manage the pull request preview instances. Runs as root on the preview host.
#   instance-on-host.sh deploy PR_NUMBER shared
#   instance-on-host.sh deploy PR_NUMBER BINARY SHA256 CONFIG
#   instance-on-host.sh remove PR_NUMBER
#   instance-on-host.sh list                             (every PR_NUMBER with an instance or a site)
#   instance-on-host.sh store-demo-password PR_NUMBER    (password on stdin)
#   instance-on-host.sh store-site PR_NUMBER             (the built client as tar.gz on stdin)
#   instance-on-host.sh collect-sites                    (a tar of every stored tar.gz on stdout)
#   instance-on-host.sh list-sites                       (sha256sum lines of the stored tar.gz files)
# remove prints removed=true or removed=false.
# "shared" copies the binary and the config of the shared preview. Every deploy starts with
# empty databases, so a pull request may change its own migrations between pushes.
# run-on-host.sh copies this directory to the host and calls this script there.
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
# shellcheck source-path=SCRIPTDIR source=layout.sh
. "$here/layout.sh"

ready_attempts=60

usage() {
  echo "usage: instance-on-host.sh deploy PR_NUMBER shared | deploy PR_NUMBER BINARY SHA256 CONFIG | remove PR_NUMBER | list | store-demo-password PR_NUMBER | store-site PR_NUMBER | collect-sites | list-sites" >&2
  exit 2
}

fail() {
  echo "instance-on-host.sh: $1" >&2
  exit 1
}

require_bootstrapped_host() {
  local name
  for name in nginx.conf pull-request-route.conf; do
    cmp -s "$here/$name" "$proxy_dir/$name" ||
      fail "$proxy_dir/$name is missing or out of date; run deploy/preview/pr/bootstrap-host.sh on this host"
  done
  for name in "$proxy_service" "$instance_unit"; do
    cmp -s "$here/$name" "/etc/systemd/system/$name" ||
      fail "/etc/systemd/system/$name is missing or out of date; run deploy/preview/pr/bootstrap-host.sh on this host"
  done
  systemctl is-active --quiet "$proxy_service" ||
    fail "$proxy_service is not running; run deploy/preview/pr/bootstrap-host.sh on this host"
}

remove_route() {
  local route
  route=$(instance_route "$1")
  [ -e "$route" ] || return 0
  rm -f "$route"
  systemctl try-reload-or-restart "$proxy_service"
}

stop_instance() {
  local service
  service=$(instance_service "$1")
  systemctl disable --quiet --now "$service"
  systemctl reset-failed "$service" 2>/dev/null || true
}

remove_instance() {
  # A host that was never prepared has no template unit, and so nothing to remove.
  [ -e "/etc/systemd/system/$instance_unit" ] || return 0
  remove_route "$1"
  stop_instance "$1"
  rm -rf "$(instance_dir "$1")"
  rm -f "$(instance_env "$1")" "$(instance_password "$1")"
}

wait_until_ready() {
  local pr_number=$1
  local service
  local url
  service=$(instance_service "$pr_number")
  url=http://127.0.0.1:$(instance_port "$pr_number")/rpc
  for _ in $(seq 1 "$ready_attempts"); do
    if curl -s -o /dev/null --max-time 2 -X OPTIONS "$url"; then
      systemctl is-active --quiet "$service"
      return
    fi
    sleep 0.5
  done
  return 1
}

abandon_deploy() {
  local pr_number=$1
  local reason=$2
  journalctl --no-pager --lines=20 --unit "$(instance_service "$pr_number")" >&2 || true
  remove_instance "$pr_number"
  fail "$reason; pull request $pr_number has no preview API now"
}

deploy_instance() {
  local pr_number=$1
  local binary=$2
  local config=$3
  local directory
  local env_file
  local port
  local service
  directory=$(instance_dir "$pr_number")
  env_file=$(instance_env "$pr_number")
  port=$(instance_port "$pr_number")
  service=$(instance_service "$pr_number")

  require_bootstrapped_host
  require_free_slot "$pr_number" "$instance_env_dir"
  [ -f "$binary" ] || fail "$binary is missing; nothing was installed"
  [ -f "$config" ] || fail "$config is missing; nothing was installed"
  stop_instance "$pr_number"
  if [ -n "$(ss -Hltn "sport = :$port")" ]; then
    fail "port $port is in use by something other than pull request $pr_number; nothing was installed"
  fi

  rm -rf "$directory"
  rm -f "$(instance_password "$pr_number")"
  install -o root -g root -m 0600 /dev/null "$env_file"
  render_instance_env "$pr_number" "$shared_env" >"$env_file"
  install -d -o root -g "$preview_user" -m 0750 "$directory" "$directory/bin"
  install -d -o "$preview_user" -g "$preview_user" -m 0750 "$directory/data" "$directory/data/tenants"
  install -o root -g root -m 0755 "$binary" "$(instance_binary "$pr_number")"
  install -o root -g "$preview_user" -m 0640 "$config" "$directory/config.yaml"

  systemctl enable --quiet --now "$service" || abandon_deploy "$pr_number" "$service did not start"
  wait_until_ready "$pr_number" || abandon_deploy "$pr_number" "$service did not answer on port $port"

  render_route "$pr_number" >"$(instance_route "$pr_number")"
  systemctl reload "$proxy_service" || abandon_deploy "$pr_number" "the proxy refused the route"
  echo "pull request $pr_number answers at /r/pr-$pr_number/ from port $port"
}

store_site() {
  local site
  local incoming
  site=$(instance_site "$1")
  incoming=$site.incoming
  [ -e "$(instance_env "$1")" ] || fail "pull request $1 has no instance"
  install -o root -g root -m 0600 /dev/null "$incoming"
  cat >"$incoming"
  if ! tar -tzf "$incoming" >/dev/null; then
    rm -f "$incoming"
    fail "the site of pull request $1 is not a complete tar.gz; the stored one is unchanged"
  fi
  mv "$incoming" "$site"
}

# Prints the file names, so that a host with no stored site gives an empty list.
stored_sites() {
  [ -d "$sites_dir" ] || return 0
  find "$sites_dir" -maxdepth 1 -type f -name 'pr-*.tar.gz' -printf '%f\n' | sort
}

if [ "$(id -u)" -ne 0 ]; then
  echo "instance-on-host.sh: run this as root on the preview host" >&2
  exit 2
fi
[ "$#" -ge 1 ] || usage
command=$1
shift

# One change at a time: the slots, the ports and the proxy are shared by every pull request.
exec 9>/run/lock/whorlytail-preview-prs.lock
flock -w 600 9 || fail "another pull request instance is still being changed"

case $command:$# in
  deploy:2)
    require_pr_number "$1"
    [ "$2" = "shared" ] || usage
    deploy_instance "$1" "$shared_binary" "$shared_config"
    ;;
  deploy:4)
    require_pr_number "$1"
    [ "$(sha256sum "$2" | cut -d ' ' -f 1)" = "$3" ] ||
      fail "the binary on this host does not have the expected sha256; nothing was installed"
    deploy_instance "$1" "$2" "$4"
    ;;
  remove:1)
    require_pr_number "$1"
    removed=false
    if [ -e "$(instance_env "$1")" ] || [ -e "$(instance_dir "$1")" ] || [ -e "$(instance_site "$1")" ]; then
      removed=true
    fi
    remove_instance "$1"
    rm -f "$(instance_site "$1")"
    echo "removed=$removed"
    ;;
  list:0)
    {
      instances_in "$instance_env_dir"
      stored_sites | sed 's/^pr-//; s/[.]tar[.]gz$//'
    } | sort -nu
    ;;
  store-demo-password:1)
    require_pr_number "$1"
    [ -e "$(instance_env "$1")" ] || fail "pull request $1 has no instance"
    install -o root -g root -m 0600 /dev/null "$(instance_password "$1")"
    cat >"$(instance_password "$1")"
    ;;
  store-site:1)
    require_pr_number "$1"
    store_site "$1"
    ;;
  collect-sites:0)
    [ -d "$sites_dir" ] || install -d -o root -g root -m 0700 "$sites_dir"
    stored_sites | tar -C "$sites_dir" -cf - --files-from=-
    ;;
  list-sites:0)
    stored_sites | while IFS= read -r name; do
      (cd "$sites_dir" && sha256sum "$name")
    done
    ;;
  *)
    usage
    ;;
esac
