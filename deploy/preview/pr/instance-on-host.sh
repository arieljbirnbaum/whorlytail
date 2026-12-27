#!/usr/bin/env bash
# Manage the pull request preview instances. Runs as root on the preview host.
#   instance-on-host.sh deploy PR_NUMBER shared
#   instance-on-host.sh deploy PR_NUMBER BINARY SHA256 CONFIG
#   instance-on-host.sh remove PR_NUMBER
#   instance-on-host.sh list                             (every PR_NUMBER with an instance or a site)
#   instance-on-host.sh issue-invite PR_NUMBER           (the invite code on stdout)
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
  echo "usage: instance-on-host.sh deploy PR_NUMBER shared | deploy PR_NUMBER BINARY SHA256 CONFIG | remove PR_NUMBER | list | issue-invite PR_NUMBER | store-demo-password PR_NUMBER | store-site PR_NUMBER | collect-sites | list-sites" >&2
  exit 2
}

fail() {
  echo "instance-on-host.sh: $1" >&2
  exit 1
}

require_bootstrapped_host() {
  local file
  for file in "${host_files[@]}"; do
    cmp -s "$here/${file##*/}" "$file" ||
      fail "$file is missing or out of date; run deploy/preview/pr/bootstrap-host.sh on this host"
  done
  systemctl is-active --quiet "$proxy_service" ||
    fail "$proxy_service is not running; run deploy/preview/pr/bootstrap-host.sh on this host"
  # Loads the rules again, in case something else on the host deleted them.
  load_firewall || fail "$firewall_service did not load the rules; nothing was installed"
}

# Reloads even when the file is already gone: an earlier attempt may have failed in between, and
# then the proxy still has the route.
remove_route() {
  rm -f "$(instance_route "$1")" &&
    systemctl try-reload-or-restart "$proxy_service"
}

stop_instance() {
  local service
  service=$(instance_service "$1")
  systemctl disable --quiet --now "$service" || return 1
  systemctl reset-failed "$service" 2>/dev/null || true
}

# The unit files that only this instance has, and its data filesystem.
create_units() {
  local pr_number=$1
  local image
  local mount
  image=$(instance_data_image "$pr_number")
  mount=$(instance_data_mount "$pr_number")
  install -o root -g root -m 0600 /dev/null "$image"
  truncate --size "$data_limit_bytes" "$image"
  mkfs.ext4 -q -m 0 "$image"
  # Takes the whole size from the host's disk now, so that an instance cannot run it out later.
  fallocate --length "$data_limit_bytes" "$image"
  render_data_mount "$pr_number" >"$unit_dir/$mount"
  install -d -o root -g root -m 0755 "$(dirname "$(instance_drop_in "$pr_number")")"
  render_drop_in "$pr_number" >"$(instance_drop_in "$pr_number")"
  systemctl daemon-reload
  systemctl start "$mount"
}

remove_units() {
  local mount
  mount=$(instance_data_mount "$1")
  if [ -e "$unit_dir/$mount" ]; then
    systemctl stop "$mount" || return 1
  fi
  rm -f "$unit_dir/$mount" &&
    rm -rf "$(dirname "$(instance_drop_in "$1")")" &&
    systemctl daemon-reload
}

remove_instance() {
  # A host that was never prepared has no template unit, and so nothing to remove.
  [ -e "$unit_dir/$instance_unit" ] || return 0
  remove_route "$1" &&
    stop_instance "$1" &&
    remove_units "$1" &&
    rm -rf "$(instance_dir "$1")" &&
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

# Runs when a deploy ends early for any reason, also a signal. A half-made instance would keep
# one of the slots.
abandon_deploy() {
  local pr_number=$1
  if remove_instance "$pr_number"; then
    echo "instance-on-host.sh: pull request $pr_number has no preview API now" >&2
  else
    echo "instance-on-host.sh: pull request $pr_number is only partly removed; run remove $pr_number" >&2
  fi
  # The server's output is in the instances' journal, what systemd says about it in the host's.
  journalctl --namespace="+$journal_namespace" --no-pager --lines=20 --unit "$(instance_service "$pr_number")" >&2 || true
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
  if ! systemctl is-active --quiet "$service" && [ -n "$(ss -Hltn "sport = :$port")" ]; then
    fail "port $port is in use by something other than pull request $pr_number; nothing was installed"
  fi

  # shellcheck disable=SC2064 # the number is fixed now; the function's variables are gone then
  trap "abandon_deploy $pr_number" EXIT
  remove_instance "$pr_number"
  install -o root -g root -m 0600 /dev/null "$env_file"
  render_instance_env "$pr_number" "$shared_env" >"$env_file"
  install -d -o root -g "$instance_user" -m 0750 "$directory" "$directory/bin"
  create_units "$pr_number"
  install -d -o "$instance_user" -g "$instance_user" -m 0750 "$directory/data" "$directory/data/tenants"
  install -o root -g root -m 0755 "$binary" "$(instance_binary "$pr_number")"
  install -o root -g "$instance_user" -m 0640 "$config" "$directory/config.yaml"

  systemctl enable --quiet --now "$service" || fail "$service did not start"
  wait_until_ready "$pr_number" || fail "$service did not answer on port $port"

  render_route "$pr_number" >"$(instance_route "$pr_number")"
  systemctl reload "$proxy_service" || fail "the proxy refused the route"
  trap - EXIT
  echo "pull request $pr_number answers at /r/pr-$pr_number/ from port $port"
}

# The binary is the pull request's own code, so it runs confined as its server does.
issue_invite() {
  local pr_number=$1
  local setting
  local -a properties=()
  while IFS= read -r setting; do
    properties+=(--property "$setting")
  done < <(instance_sandbox "$pr_number" "$unit_dir/$instance_unit")
  systemd-run --quiet --wait --pipe --collect "${properties[@]}" \
    --property "Requires=$firewall_service" --property "After=$firewall_service" \
    --property "RuntimeMaxSec=$invite_limit_seconds" -- \
    "$(instance_binary "$pr_number")" issue-invite </dev/null ||
    fail "the server of pull request $pr_number issued no invite within $invite_limit_seconds seconds"
}

# Reads the upload before the caller takes the lock, so that a slow one holds up nobody else.
receive_site() {
  install -d -o root -g root -m 0700 "$sites_dir"
  incoming=$(mktemp "$sites_dir/incoming.XXXXXX")
  trap 'rm -f "$incoming"' EXIT
  head -c "$((upload_limit_bytes + 1))" >"$incoming"
  [ "$(stat -c %s "$incoming")" -le "$upload_limit_bytes" ] ||
    fail "the site of pull request $1 is over $upload_limit_bytes bytes; the stored one is unchanged"
  tar -tzf "$incoming" >/dev/null ||
    fail "the site of pull request $1 is not a complete tar.gz; the stored one is unchanged"
}

require_instance() {
  [ -e "$(instance_env "$1")" ] || fail "pull request $1 has no instance"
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

case $command:$# in
  store-site:1)
    require_pr_number "$1"
    receive_site "$1"
    ;;
  store-demo-password:1)
    require_pr_number "$1"
    password=$(cat)
    ;;
esac
take_host_lock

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
  issue-invite:1)
    require_pr_number "$1"
    require_instance "$1"
    issue_invite "$1"
    ;;
  store-demo-password:1)
    require_instance "$1"
    install -o root -g root -m 0600 /dev/null "$(instance_password "$1")"
    printf '%s\n' "$password" >"$(instance_password "$1")"
    ;;
  store-site:1)
    require_instance "$1"
    mv "$incoming" "$(instance_site "$1")"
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
