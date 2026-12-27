#!/bin/bash
# Change the previews on this host. Runs as root, from the root-owned copy in library_dir.
#   preview-host.sh deploy PR_NUMBER shared
#   preview-host.sh deploy PR_NUMBER BINARY_SHA256 BINARY_BYTES CONFIG_SHA256 CONFIG_BYTES
#   preview-host.sh deploy-shared BINARY_SHA256 BINARY_BYTES CONFIG_SHA256 CONFIG_BYTES
#   preview-host.sh remove PR_NUMBER
#   preview-host.sh list                    (every PR_NUMBER with an instance or a site)
#   preview-host.sh store-site PR_NUMBER    (the built client as tar.gz on stdin)
#   preview-host.sh collect-sites           (a tar of every stored tar.gz on stdout)
#   preview-host.sh list-sites              (sha256sum lines of the stored tar.gz files)
#   preview-host.sh issue-invite TARGET     (the invite code on stdout)
#   preview-host.sh seed TARGET             (the demo password on stdin)
#   preview-host.sh verify-cookie           (the demo password on stdin)
#   preview-host.sh delete-account USERNAME
# TARGET is a PR_NUMBER or "shared", the shared preview. The last two are for the shared preview.
# The deploys read the binary and then the config from stdin. "shared" instead of them copies
# what the shared preview runs. Every deploy of a pull request starts with empty databases, so it
# may change its own migrations between pushes. remove prints removed=true or removed=false.
# An empty password for a pull request makes seed generate one, in a file for root only.
#
# The deploy account may run this with any arguments and any input. Neither may name a path, a
# unit or a command, and nothing that was uploaded runs outside the sandbox of its service.
set -euo pipefail
export PATH=/usr/sbin:/usr/bin:/sbin:/bin LC_ALL=C
umask 022
cd /

here=$(dirname "$(readlink -f "$0")")
# shellcheck source-path=SCRIPTDIR source=layout.sh
. "$here/layout.sh"

usage() {
  sed -n '3,14s/^#   //p' "$here/preview-host.sh" >&2
  exit 2
}

fail() {
  echo "preview-host.sh: $1" >&2
  exit 1
}

require_target() {
  [ "$1" = "shared" ] || require_pr_number "$1"
}

require_checksum() {
  [[ $1 =~ ^[0-9a-f]{64}$ ]] || fail "a checksum must be 64 lowercase hex digits"
}

require_size() {
  local size=$1
  local limit=$2
  local label=$3
  [[ $size =~ ^[1-9][0-9]{0,11}$ ]] || fail "the size of the $label must be a positive integer"
  [ "$size" -le "$limit" ] || fail "the $label is over $limit bytes; nothing was installed"
}

require_bootstrapped_host() {
  local file
  for file in "${host_files[@]}"; do
    cmp -s "$here/${file##*/}" "$file" ||
      fail "$file is missing or out of date; run deploy/preview/pr/bootstrap-host.sh on this host"
  done
  render_shared_unit "$here/whorlytail-server.service.template" | cmp -s - "$shared_unit" ||
    fail "$shared_unit is missing or out of date; run deploy/preview/pr/bootstrap-host.sh on this host"
  systemctl is-active --quiet "$proxy_service" ||
    fail "$proxy_service is not running; run deploy/preview/pr/bootstrap-host.sh on this host"
  # Loads the rules again, in case something else on the host deleted them.
  load_firewall || fail "$firewall_service did not load the rules; nothing was installed"
}

# Holds one of a few places, so that no number of connections can fill the disk with uploads.
take_upload_slot() {
  local slot
  install -d -o root -g root -m 0700 "$lock_dir" "$uploads_dir"
  for slot in $(seq 1 "$upload_slots"); do
    exec 8>"$lock_dir/upload-$slot"
    if flock -n 8; then
      upload=$uploads_dir/$slot
      return
    fi
  done
  fail "$upload_slots uploads are already under way; try again later"
}

# Reads the upload before the caller takes the host lock, so that a slow one holds up nobody else.
receive_upload() {
  local limit=$1
  take_upload_slot
  trap 'rm -rf "$upload"' EXIT
  # A killed command may have left its files here.
  rm -rf "$upload"
  install -d -o root -g root -m 0700 "$upload"
  timeout "$upload_limit_seconds" head -c "$((limit + 1))" >"$upload/received" ||
    fail "the upload did not end within $upload_limit_seconds seconds; nothing was changed"
}

require_same_checksum() {
  local file=$1
  local expected=$2
  local label=$3
  [ "$(sha256sum <"$file" | cut -d ' ' -f 1)" = "$expected" ] ||
    fail "the $label on this host does not have the expected sha256; nothing was installed"
}

receive_server() {
  local binary_sha256=$1
  local binary_bytes=$2
  local config_sha256=$3
  local config_bytes=$4
  require_checksum "$binary_sha256"
  require_size "$binary_bytes" "$upload_limit_bytes" "server binary"
  require_checksum "$config_sha256"
  require_size "$config_bytes" "$config_limit_bytes" "config"
  receive_upload "$((binary_bytes + config_bytes))"
  [ "$(stat -c %s "$upload/received")" -eq "$((binary_bytes + config_bytes))" ] ||
    fail "the upload does not have the announced size; nothing was installed"
  head -c "$binary_bytes" "$upload/received" >"$upload/whorlytail-server"
  tail -c "$config_bytes" "$upload/received" >"$upload/config.yaml"
  rm "$upload/received"
  require_same_checksum "$upload/whorlytail-server" "$binary_sha256" "server binary"
  require_same_checksum "$upload/config.yaml" "$config_sha256" "config"
}

# Lists the archive as an account without rights, because its content may be hostile.
receive_site() {
  receive_upload "$upload_limit_bytes"
  [ "$(stat -c %s "$upload/received")" -le "$upload_limit_bytes" ] ||
    fail "the site of pull request $1 is over $upload_limit_bytes bytes; the stored one is unchanged"
  timeout "$upload_limit_seconds" runuser -u nobody -- tar -tzf - <"$upload/received" >/dev/null 2>&1 ||
    fail "the site of pull request $1 is not a complete tar.gz; the stored one is unchanged"
}

receive_password() {
  local rest
  { IFS= read -r -n 256 -t 60 password && read -r -n 1 -t 60 rest; } || true
  { [ -z "${rest-}" ] && [ "${#password}" -le 255 ]; } || fail "the password must be a single line of at most 255 characters"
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
  local slot=$2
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
  render_drop_in "$slot" >"$(instance_drop_in "$pr_number")"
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

# The settings go last, because they hold the port and make the pull request appear in list. A
# removal that was cut off is finished by the next one.
remove_instance() {
  # A host that was never prepared has no template unit, and so nothing to remove.
  [ -e "$unit_dir/$instance_unit" ] || return 0
  remove_route "$1" &&
    stop_instance "$1" &&
    remove_units "$1" &&
    rm -rf "$(instance_dir "$1")" &&
    rm -f "$(instance_password "$1")" "$(instance_env "$1")"
}

# The lines are the pull request's own output. Indented, none of them is a command to the
# workflow that shows this log.
print_instance_log() {
  journalctl --namespace="+$journal_namespace" --no-pager --lines=20 --unit "$(instance_service "$1")" |
    sed 's/^/  | /' >&2 || true
}

# Runs when a deploy ends early for any reason, also a signal. A half-made instance would keep
# its place among the instances.
abandon_deploy() {
  local pr_number=$1
  if remove_instance "$pr_number"; then
    echo "preview-host.sh: pull request $pr_number has no preview API now" >&2
  else
    echo "preview-host.sh: pull request $pr_number is only partly removed; run remove $pr_number" >&2
  fi
  # The server's output is in the instances' journal, what systemd says about it in the host's.
  print_instance_log "$pr_number"
  rm -rf "${upload-}"
}

deploy_instance() {
  local pr_number=$1
  local binary=$2
  local config=$3
  local directory
  local env_file
  local slot
  local service
  directory=$(instance_dir "$pr_number")
  env_file=$(instance_env "$pr_number")
  service=$(instance_service "$pr_number")

  require_bootstrapped_host
  [ -f "$binary" ] || fail "$binary is missing; nothing was installed"
  [ -f "$config" ] || fail "$config is missing; nothing was installed"
  slot=$(choose_slot "$pr_number" "$instance_env_dir")

  # shellcheck disable=SC2064 # the number is fixed now; the function's variables are gone then
  trap "abandon_deploy $pr_number" EXIT
  remove_instance "$pr_number"
  remove_routes_to "$slot"
  install -o root -g root -m 0600 /dev/null "$env_file"
  render_instance_env "$pr_number" "$slot" "$shared_env" >"$env_file"
  install -d -o root -g "$instance_user" -m 0750 "$directory" "$directory/bin"
  create_units "$pr_number" "$slot"
  install -d -o "$instance_user" -g "$instance_user" -m 0750 "$directory/data" "$directory/data/tenants"
  install -o root -g root -m 0755 "$binary" "$(instance_binary "$pr_number")"
  install -o root -g "$instance_user" -m 0640 "$config" "$directory/config.yaml"

  systemctl enable --quiet --now "$service" || fail "$service did not start"
  wait_until_ready "$pr_number" "$slot" || fail "$service did not answer on port $slot"
  add_route "$pr_number" "$slot" || fail "the route was not added"
  trap 'rm -rf "${upload-}"' EXIT
  echo "pull request $pr_number answers at /r/pr-$pr_number/ from port $slot"
}

# Keeps the replaced binary, and only the newest few of those, so that deploys cannot fill the disk.
keep_previous_binary() {
  previous=$shared_binary.prev-$(sha256sum <"$shared_binary" | cut -c 1-8)
  cp -p "$shared_binary" "$previous"
  touch "$previous"
  find "$(dirname "$shared_binary")" -maxdepth 1 -name "${shared_binary##*/}.prev-*" -printf '%T@ %p\n' |
    sort -rn | tail -n +4 | cut -d ' ' -f 2- | xargs -r -d '\n' rm -f
  echo "previous binary kept as $previous"
}

deploy_shared() {
  local binary=$1
  local config=$2
  require_bootstrapped_host
  if [ -e "$shared_accounts_db" ]; then
    runuser -u "$preview_user" -- python3 "$here/refuse-old-schema-with-accounts.py" "$shared_accounts_db"
  fi
  keep_previous_binary
  install -d -o root -g "$preview_user" -m 0750 "$(dirname "$shared_config")" "$(dirname "$shared_binary")"
  install -o root -g root -m 0755 "$binary" "$shared_binary"
  install -o root -g "$preview_user" -m 0640 "$config" "$shared_config"
  # Not as root: the server can write in the directory above it, and could have put a link here.
  runuser -u "$preview_user" -- mkdir -p -m 0750 "$shared_tenants_dir"
  systemctl enable --quiet "$shared_service"
  systemctl reset-failed "$shared_service" 2>/dev/null || true
  systemctl restart "$shared_service" || true
  for _ in $(seq 1 "$ready_attempts"); do
    if curl -s -o /dev/null --max-time 2 -X OPTIONS "http://127.0.0.1:$shared_port/rpc"; then
      echo "installed $shared_binary sha256 $(sha256sum <"$shared_binary" | cut -d ' ' -f 1)"
      return
    fi
    sleep 0.5
  done
  fail "$shared_service does not answer after the restart; see journalctl -u $shared_service. To go back, copy $previous over $shared_binary and restart it"
}

# Runs a target's own binary, which someone uploaded, confined as its server is.
run_server_command() {
  local target=$1
  local binary
  local settings
  local setting
  local -a properties=()
  shift
  if [ "$target" = "shared" ]; then
    binary=$shared_binary
    settings=$(unit_sandbox "$shared_unit" "$unit_dir/$shared_service.d/confine.conf")
  else
    binary=$(instance_binary "$target")
    settings=$(instance_sandbox "$target" "$unit_dir/$instance_unit")
  fi
  while IFS= read -r setting; do
    properties+=(--property "$setting")
  done <<<"$settings"
  systemd-run --quiet --wait --pipe --collect "${properties[@]}" \
    --property "Requires=$firewall_service" --property "After=$firewall_service" \
    --property "RuntimeMaxSec=$invite_limit_seconds" -- "$binary" "$@" </dev/null
}

issue_invite() {
  run_server_command "$1" issue-invite ||
    fail "the server of $(name_of "$1") issued no invite within $invite_limit_seconds seconds"
}

name_of() {
  if [ "$1" = "shared" ]; then
    echo "the shared preview"
  else
    echo "pull request $1"
  fi
}

# Runs one of this directory's clients of a preview API, as a user that exists only for that long.
run_client() {
  systemd-run --quiet --wait --pipe --collect \
    --property DynamicUser=yes --property ProtectHome=yes --property PrivateDevices=yes \
    --property CapabilityBoundingSet= --property IPAddressDeny=any --property IPAddressAllow=localhost \
    --property "RuntimeMaxSec=$seed_limit_seconds" -- python3 "$@"
}

shared_setting() {
  sed -n "s/^$1=//p" "$shared_env"
}

seed_demo() {
  local target=$1
  local origin=http://127.0.0.1:$public_port
  local invite
  if [ "$target" != "shared" ]; then
    require_instance "$target"
    origin=http://127.0.0.1:$(instance_port "$target" "$instance_env_dir")
    if [ -z "$password" ]; then
      password=$(python3 -c 'import secrets; print(secrets.token_urlsafe(24))')
      install -o root -g root -m 0600 /dev/null "$(instance_password "$target")"
      printf '%s\n' "$password" >"$(instance_password "$target")"
    fi
  fi
  [ "${#password}" -ge 8 ] || fail "the password must be 8 to 255 characters"
  invite=$(issue_invite "$target" | head -c 1024)
  # Loading the data takes a while and changes nothing that the lock protects.
  flock -u 9
  printf '%s\n%s\n' "$invite" "$password" | run_client "$here/seed-fixtures.py" \
    "$origin" "$(shared_setting WHORLYTAIL_SERVER_NAME)" "$demo_username" "$demo_time_zone"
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
  echo "preview-host.sh: run this as root on the preview host" >&2
  exit 2
fi
[ "$#" -ge 1 ] || usage
command=$1
shift

# Everything from outside is checked and received here, before the lock.
case $command:$# in
  deploy:2)
    require_pr_number "$1"
    [ "$2" = "shared" ] || usage
    ;;
  deploy:5)
    require_pr_number "$1"
    receive_server "$2" "$3" "$4" "$5"
    ;;
  deploy-shared:4) receive_server "$1" "$2" "$3" "$4" ;;
  store-site:1)
    require_pr_number "$1"
    receive_site "$1"
    ;;
  remove:1) require_pr_number "$1" ;;
  issue-invite:1) require_target "$1" ;;
  seed:1)
    require_target "$1"
    receive_password
    ;;
  verify-cookie:0) receive_password ;;
  delete-account:1)
    [[ $1 =~ ^[a-z0-9._][a-z0-9._-]{0,63}$ ]] || fail "USERNAME must be a lowercase account name"
    ;;
  list:0 | collect-sites:0 | list-sites:0) ;;
  *) usage ;;
esac
take_host_lock

case $command:$# in
  deploy:2) deploy_instance "$1" "$shared_binary" "$shared_config" ;;
  deploy:5) deploy_instance "$1" "$upload/whorlytail-server" "$upload/config.yaml" ;;
  deploy-shared:4) deploy_shared "$upload/whorlytail-server" "$upload/config.yaml" ;;
  remove:1)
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
  store-site:1)
    require_instance "$1"
    install -d -o root -g root -m 0700 "$sites_dir"
    install -o root -g root -m 0600 "$upload/received" "$upload/site"
    mv "$upload/site" "$(instance_site "$1")"
    ;;
  collect-sites:0)
    install -d -o root -g root -m 0700 "$sites_dir"
    stored_sites | tar -C "$sites_dir" -cf - --files-from=-
    ;;
  list-sites:0)
    stored_sites | while IFS= read -r name; do
      (cd "$sites_dir" && sha256sum "$name")
    done
    ;;
  issue-invite:1)
    [ "$1" = "shared" ] || require_instance "$1"
    issue_invite "$1"
    ;;
  seed:1) seed_demo "$1" ;;
  verify-cookie:0)
    flock -u 9
    printf '%s\n' "$password" | run_client "$here/verify-cookie-localhost.py" \
      "http://127.0.0.1:$public_port" "$(shared_setting WHORLYTAIL_ALLOWED_ORIGIN)" "$demo_username"
    ;;
  delete-account:1) run_server_command shared delete-account "$1" --confirm ;;
esac
