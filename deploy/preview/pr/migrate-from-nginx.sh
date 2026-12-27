#!/usr/bin/env bash
# Move the preview host from the nginx proxy of commit c00d84152f7cf09bc57f989bf236394eeebed429 to
# this version, once. Run as root, from a checkout:
#   sudo deploy/preview/pr/migrate-from-nginx.sh check
#   sudo deploy/preview/pr/migrate-from-nginx.sh install
# It does what bootstrap-host.sh does, gives each instance a port of the pool, and keeps its
# databases. When it fails or is interrupted, it puts nginx and the old ports back. After a loss of
# power, run install again. When the host has moved, delete this file and check-migration.sh.
set -euo pipefail

# shellcheck source-path=SCRIPTDIR source=bootstrap-host.sh
. "$(dirname "${BASH_SOURCE[0]}")/bootstrap-host.sh"

nginx_packages() {
  [ -s "$installed_packages" ] || return 0
  sed -n '/^nginx/p' "$installed_packages" | sort -u
}

check_migration() {
  local pr_number
  for pr_number in $(instances); do
    if is_slot "$(instance_port "$pr_number")"; then
      echo "pull request $pr_number: keeps port $(instance_port "$pr_number") and restarts"
    else
      echo "pull request $pr_number: port $(instance_port "$pr_number") moves to one from $first_slot to $last_slot"
    fi
  done
  echo "packages to remove afterwards: $(nginx_packages | tr '\n' ' ')"
  check_host
}

remember_instances() {
  local pr_number
  for pr_number in $(instances); do
    if systemctl is-active --quiet "$(instance_service "$pr_number")"; then
      was_active+=("$(instance_service "$pr_number")")
    fi
  done
}

move_instances() {
  local pr_number
  local slot
  local service
  local drop_in
  for pr_number in $(instances); do
    service=$(instance_service "$pr_number")
    drop_in=$(instance_drop_in "$pr_number")
    slot=$(choose_slot "$pr_number")
    moved+=("$pr_number")
    systemctl stop "$service"
    install -d -o root -g root -m 0755 "$(dirname "$drop_in")"
    render_drop_in "$slot" >"$drop_in"
    sed -i '/^WHORLYTAIL_PORT=/d' "$(instance_env "$pr_number")"
    systemctl daemon-reload
    # One that did not run before may be broken, or a migration that was cut off had stopped it.
    if was_running "$service"; then
      { restart_unit "$service" && wait_until_ready "$pr_number" "$slot"; } ||
        fail "pull request $pr_number does not answer on port $slot"
    elif systemctl is-enabled --quiet "$service"; then
      restart_unit "$service" || say "pull request $pr_number does not start; deploy it again"
    fi
    echo "pull request $pr_number now has port $slot"
  done
  sync_routes
}

return_instances() {
  local pr_number
  local service
  for pr_number in "${moved[@]}"; do
    service=$(instance_service "$pr_number")
    systemctl stop "$service"
    if was_running "$service"; then
      restart_unit "$service"
      wait_until_ready "$pr_number" "$(instance_port "$pr_number")" ||
        say "pull request $pr_number does not answer; deploy it again"
    fi
  done
}

# Runs however the migration ends.
finish_migration() {
  local status=$?
  trap '' HUP INT TERM
  set +e
  if [ "$changing" = "true" ]; then
    restore_host
    return_instances
  fi
  rm -rf "$scratch"
  exit "$status"
}

# nginx.conf goes last, because it says that the host has not moved yet.
remove_nginx() {
  local -a packages
  mapfile -t packages < <(nginx_packages)
  if [ "${#packages[@]}" -gt 0 ]; then
    if DEBIAN_FRONTEND=noninteractive dpkg --purge "${packages[@]}"; then
      sed -i '/^nginx/d' "$installed_packages"
      systemctl unmask --quiet nginx.service
    else
      say "nginx is not in use any more, but these packages could not be removed: ${packages[*]}"
    fi
  fi
  rm -f "$proxy_dir/pull-request-route.conf" "$proxy_dir/nginx.conf"
}

migrate_host() {
  begin_install
  moved=()
  remember_instances
  trap finish_migration EXIT
  apply_install
  find "$sites_dir" -type f -exec chown "root:$deploy_user" {} + -exec chmod 0640 {} +
  move_instances
  changing=false
  remove_nginx
  report_install
}

[ "$(id -u)" -eq 0 ] || fail "run this as root on the preview host"
[ -e "$proxy_dir/nginx.conf" ] || fail "this host does not have the nginx proxy; use bootstrap-host.sh"
case $#:${1-} in
  1:check) check_migration ;;
  1:install)
    take_host_lock
    migrate_host
    ;;
  *)
    echo "usage: migrate-from-nginx.sh check | install" >&2
    exit 2
    ;;
esac
