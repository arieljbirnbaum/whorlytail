#!/usr/bin/env bash
# Prepare the preview host. Run as root, from a checkout:
#   sudo deploy/preview/pr/bootstrap-host.sh check
#   sudo deploy/preview/pr/bootstrap-host.sh install
#   sudo deploy/preview/pr/bootstrap-host.sh authorize < PUBLIC_KEY_FILE
#   sudo deploy/preview/pr/bootstrap-host.sh undo
# check changes nothing and prints what install would do.
# install puts a loopback proxy on the port the Cloudflare tunnel already uses, moves the shared
# preview server behind it, and adds the account that preview workflows deploy with. Run it again
# to bring changed scripts, units or proxy settings of this directory to the host. It also moves
# a host with the nginx proxy and its instances to this version. When it fails or is interrupted,
# it puts back what was there.
# authorize makes the public key on stdin the only one that can log in to the deploy account.
# undo removes every pull request instance and all that install and authorize added.
# The production service and its files are never touched.
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/../../.." && pwd)
# shellcheck source-path=SCRIPTDIR source=layout.sh
. "$here/layout.sh"

caddy_binary=/usr/bin/caddy
nft_binary=/usr/sbin/nft
sshd_binary=/usr/sbin/sshd
visudo_binary=/usr/sbin/visudo
installed_packages=$proxy_dir/installed-packages
# Exists when install brought the caddy package, whose purge leaves its account behind.
added_caddy_account=$proxy_dir/added-caddy-account
# The package has services of its own. Only the proxy unit runs caddy here.
caddy_package_services=(caddy.service caddy-api.service)
answer_attempts=60
# The one that this is tested with. An older one may ignore part of the instances' sandbox.
needed_systemd=259

usage() {
  echo "usage: bootstrap-host.sh check | install | authorize | undo" >&2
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
  [ -x "$caddy_binary" ] || echo caddy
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

# Room for every instance: the databases, the binary and the built client. And for the uploads.
require_disk_space() {
  local available
  local needed=$((instance_limit * (data_limit_bytes + 2 * upload_limit_bytes) + upload_slots * 2 * upload_limit_bytes))
  available=$(df --output=avail --block-size=1 "$preview_root" | tail -n 1)
  [ "$available" -ge "$needed" ] ||
    fail "$preview_root has $((available / 1024 / 1024)) MB free, but $instance_limit instances can take $((needed / 1024 / 1024)) MB"
}

shared_setting() {
  sed -n "s/^$1=//p" "$shared_env"
}

# install makes the shared preview's unit from the template, and a deploy keeps its settings.
require_shared_settings() {
  local name
  while IFS= read -r name; do
    [ -n "$(shared_setting "$name")" ] || fail "$shared_env has no $name; add it first"
  done < <(sed -n 's/^\(WHORLYTAIL_[A-Z_]*\)=.*/\1/p' "$root/deploy/server/server.env.template")
  [ "$(shared_setting WHORLYTAIL_ACCOUNTS_DB)" = "$shared_accounts_db" ] ||
    fail "WHORLYTAIL_ACCOUNTS_DB in $shared_env is not $shared_accounts_db"
  [ "$(shared_setting WHORLYTAIL_TENANTS_DIR)" = "$shared_tenants_dir" ] ||
    fail "WHORLYTAIL_TENANTS_DIR in $shared_env is not $shared_tenants_dir"
  [ "$(shared_setting WHORLYTAIL_CONFIG)" = "$shared_config" ] ||
    fail "WHORLYTAIL_CONFIG in $shared_env is not $shared_config"
}

require_ready_host() {
  local current_port
  local file
  local tool
  id "$preview_user" >/dev/null 2>&1 || fail "user $preview_user does not exist; set up the shared preview server first"
  for file in "$shared_env" "$shared_binary" "$shared_config" "$shared_unit"; do
    [ -f "$file" ] || fail "$file is missing; set up the shared preview server first"
  done
  require_shared_settings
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
  if [ ! -x "$caddy_binary" ] && command -v caddy >/dev/null; then
    fail "caddy is at $(command -v caddy), but the proxy unit needs $caddy_binary"
  fi
  for tool in mkfs.ext4 fallocate flock ss sudo python3 "$sshd_binary" "$visudo_binary"; do
    command -v "$tool" >/dev/null || fail "$tool is missing; the previews need it"
  done
  "$visudo_binary" -cqf "$here/${sudo_rule##*/}" >/dev/null || fail "sudo refuses ${sudo_rule##*/}"
  [ "$(systemd_version)" -ge "$needed_systemd" ] ||
    fail "systemd is $(systemd_version), but the instance unit needs $needed_systemd; an older one may ignore part of its sandbox"
  # A host that has instances already gave them their space.
  [ -d "$instances_dir" ] || require_disk_space
}

# Refuses when sshd would not let the deploy account in with its key.
require_ssh_access() {
  local settings
  install -d -m 0755 /run/sshd
  settings=$("$sshd_binary" -T -C "user=$deploy_user,host=localhost,addr=127.0.0.1") || fail "sshd refuses its own config"
  grep -qx 'pubkeyauthentication yes' <<<"$settings" || fail "sshd accepts no keys (PubkeyAuthentication)"
  grep -Eq '^authorizedkeysfile (.* )?(%h/)?[.]ssh/authorized_keys( |$)' <<<"$settings" ||
    fail "sshd does not read .ssh/authorized_keys of $deploy_user (AuthorizedKeysFile)"
  if grep -q '^allowusers ' <<<"$settings" && ! grep -Eqx "allowusers $deploy_user" <<<"$settings"; then
    fail "sshd lets in only some accounts; add $deploy_user to AllowUsers first"
  fi
  if grep -q '^allowgroups ' <<<"$settings" && ! grep -Eqx "allowgroups $deploy_user" <<<"$settings"; then
    fail "sshd lets in only some groups; add $deploy_user to AllowGroups first"
  fi
}

# Prints the instances that install gives another port.
instances_to_move() {
  local pr_number
  instances_in "$instance_env_dir" | while IFS= read -r pr_number; do
    is_slot "$(instance_port "$pr_number" "$instance_env_dir")" || echo "$pr_number"
  done
}

check_host() {
  local -a missing
  local added
  local pr_number
  require_ready_host
  require_ssh_access
  mapfile -t missing < <(missing_packages)
  echo "shared preview: $(systemctl is-active "$shared_service" || true) on port $(shared_port_now)"
  echo "proxy: $(systemctl is-active "$proxy_service" || true)"
  echo "firewall: $(systemctl is-active "$firewall_timer" || true)"
  echo "user $instance_user: $(id "$instance_user" 2>/dev/null || echo "install will add it")"
  echo "user $deploy_user: $(id "$deploy_user" 2>/dev/null || echo "install will add it")"
  echo "installed scripts: $(library_state)"
  for pr_number in $(instances_to_move); do
    echo "pull request $pr_number: port $(instance_port "$pr_number" "$instance_env_dir") moves to one from $first_slot to $last_slot"
  done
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
  if [ -s "$installed_packages" ] && grep -q '^nginx' "$installed_packages"; then
    echo "packages to remove afterwards: $(grep '^nginx' "$installed_packages" | sort -u | tr '\n' ' ')"
  fi
  if [ -x "$nft_binary" ]; then
    accepts_firewall || fail "the kernel refuses firewall.nft"
  else
    echo "the firewall rules can only be checked once nftables is installed; install does that before it changes a server"
  fi
  echo "this host is ready for install"
}

library_state() {
  if [ ! -d "$library_dir" ]; then
    echo "install will add them"
  elif [ "$(library_digest "" "$library_dir" 2>/dev/null)" = "$(library_digest "$root" "")" ]; then
    echo "the same as in this checkout"
  else
    echo "different from this checkout; install will replace them"
  fi
}

install_packages() {
  local -a missing
  local added
  mapfile -t missing < <(missing_packages)
  [ "${#missing[@]}" -gt 0 ] || return 0
  apt-get update
  added=$(packages_to_add "${missing[@]}")
  if [ ! -x "$caddy_binary" ]; then
    systemctl mask --quiet "${caddy_package_services[@]}"
    getent passwd caddy >/dev/null || : >"$added_caddy_account"
  fi
  echo "$added" >>"$installed_packages"
  # needrestart would restart other services whose libraries it finds outdated.
  NEEDRESTART_SUSPEND=1 DEBIAN_FRONTEND=noninteractive apt_install -y "${missing[@]}"
  [ -x "$caddy_binary" ] || fail "the caddy package did not install $caddy_binary"
  [ -x "$nft_binary" ] || fail "the nftables package did not install $nft_binary"
}

# Prints everything of install that a failure puts back, except packages and accounts.
managed_paths() {
  local path
  for path in "${host_files[@]}" "$proxy_dir" "$library_dir" "$(dirname "$shared_env")" "$shared_unit" \
    "$unit_dir/$shared_service.d" "$unit_dir/${instance_unit%.service}"*.service.d; do
    [ ! -e "$path" ] || printf '%s\n' "$path"
  done
}

remember_host() {
  local service
  local -a services=("$firewall_timer" "$shared_service" "$proxy_service")
  while IFS= read -r service; do
    services+=("$(instance_service "$service")")
  done < <(instances_in "$instance_env_dir")
  for service in "${services[@]}"; do
    if systemctl is-active --quiet "$service"; then
      was_active+=("$service")
    fi
  done
  managed_paths | tar -P -cf "$scratch/before.tar" --files-from=-
}

was_running() {
  [[ " ${was_active[*]} " == *" $1 "* ]]
}

return_shared_preview() {
  if [ -e "$unit_dir/$proxy_service" ]; then
    systemctl disable --quiet --now "$proxy_service"
  fi
  set_shared_port "$public_port"
  if answers_on "$public_port"; then
    say "the shared preview is back on port $public_port, without the proxy"
  else
    say "the shared preview does not answer on port $public_port either; look at journalctl -u $shared_service"
  fi
}

restore_host() {
  local service
  local pr_number
  say "putting back what was there before"
  for service in "$proxy_service" "$firewall_timer"; do
    if [ -e "$unit_dir/$service" ] && ! was_running "$service"; then
      systemctl disable --quiet --now "$service"
    fi
  done
  managed_paths | xargs -r -d '\n' rm -rf
  tar -P -xf "$scratch/before.tar"
  systemctl daemon-reload
  if [ -e "$unit_dir/$firewall_service" ]; then
    load_firewall
  else
    remove_firewall
  fi
  for service in "$firewall_timer" "$shared_service" "$proxy_service"; do
    if was_running "$service"; then
      restart_unit "$service"
    fi
  done
  for pr_number in "${moved[@]}"; do
    service=$(instance_service "$pr_number")
    systemctl stop "$service"
    if was_running "$service"; then
      restart_unit "$service"
      wait_until_ready "$pr_number" "$(instance_port "$pr_number" "$instance_env_dir")" ||
        say "pull request $pr_number does not answer; deploy it again"
    fi
  done
  if was_running "$proxy_service" && answers_on "$public_port"; then
    say "the previous proxy config and units are running again"
  else
    return_shared_preview
  fi
}

# Runs however the install ends.
finish_install() {
  local status=$?
  trap '' HUP INT TERM
  set +e
  if [ "$changing" = "true" ]; then
    restore_host
  fi
  rm -rf "$scratch"
  exit "$status"
}

add_accounts() {
  id "$instance_user" >/dev/null 2>&1 ||
    useradd --system --user-group --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin "$instance_user"
  id "$deploy_user" >/dev/null 2>&1 ||
    useradd --system --user-group --no-create-home --home-dir "$deploy_home" --shell /bin/sh "$deploy_user"
  # No password matches this, but unlike a locked account it can log in with a key.
  usermod --password '*' "$deploy_user"
  # Root owns all of it, so the account cannot change how it is let in.
  install -d -o root -g root -m 0755 "$deploy_home" "$(dirname "$deploy_keys")"
}

# Replaces the directory as a whole, because a script that is running still reads its old file.
install_library() {
  local source
  rm -rf "$library_dir.new" "$library_dir.old"
  install -d -o root -g root -m 0755 "$library_dir.new"
  for source in "${library_sources[@]}"; do
    install -o root -g root -m 0644 "$root/$source" "$library_dir.new/${source##*/}"
  done
  chmod 0755 "$library_dir.new/preview-host.sh" "$library_dir.new/ssh-gateway.sh"
  if [ -e "$library_dir" ]; then
    mv "$library_dir" "$library_dir.old"
  fi
  mv "$library_dir.new" "$library_dir"
  rm -rf "$library_dir.old"
}

install_files() {
  local file
  local mode
  for file in "${host_files[@]}"; do
    mode=0644
    [ "$file" != "$sudo_rule" ] || mode=0440
    install -d -o root -g root "$(dirname "$file")"
    install -o root -g root -m "$mode" "$library_dir/${file##*/}" "$file"
  done
  render_shared_unit "$library_dir/whorlytail-server.service.template" >"$scratch/shared-unit"
  install -o root -g root -m 0644 "$scratch/shared-unit" "$shared_unit"
}

shared_files_now() {
  { cat "$shared_unit" "$unit_dir/$shared_service.d/confine.conf" "$shared_env" 2>/dev/null || true; } | sha256sum
}

# Gives each instance a port of the pool and a route for the proxy, and keeps its databases.
place_instances() {
  local pr_number
  local slot
  local service
  local drop_in
  for pr_number in $(instances_in "$instance_env_dir"); do
    service=$(instance_service "$pr_number")
    drop_in=$(instance_drop_in "$pr_number")
    slot=$(choose_slot "$pr_number" "$instance_env_dir") || return 1
    if [ "$(instance_port "$pr_number" "$instance_env_dir")" != "$slot" ] || ! render_drop_in "$slot" | cmp -s - "$drop_in"; then
      moved+=("$pr_number")
      systemctl stop "$service"
      remove_routes_to "$slot"
      install -d -o root -g root -m 0755 "$(dirname "$drop_in")"
      render_drop_in "$slot" >"$drop_in"
      sed -i "s/^WHORLYTAIL_PORT=.*/WHORLYTAIL_PORT=$slot/" "$(instance_env "$pr_number")"
      systemctl daemon-reload
      if was_running "$service"; then
        restart_unit "$service"
        wait_until_ready "$pr_number" "$slot" || fail "pull request $pr_number does not answer on port $slot"
      fi
      echo "pull request $pr_number now has port $slot"
    fi
    # A deploy enables the unit only when everything else of the instance is there.
    if systemctl is-enabled --quiet "$service"; then
      add_route "$pr_number" "$slot"
    else
      remove_route "$pr_number"
    fi
  done
}

# What the version of this directory with nginx left on the host.
remove_nginx() {
  local -a packages
  rm -f "$proxy_dir/nginx.conf" "$proxy_dir/pull-request-route.conf" "$routes_dir"/pr-*.conf
  [ -s "$installed_packages" ] || return 0
  mapfile -t packages < <(grep '^nginx' "$installed_packages" | sort -u)
  [ "${#packages[@]}" -gt 0 ] || return 0
  if DEBIAN_FRONTEND=noninteractive dpkg --purge "${packages[@]}"; then
    sed -i '/^nginx/d' "$installed_packages"
    systemctl unmask --quiet nginx.service
  else
    say "nginx is not in use any more, but these packages could not be removed: ${packages[*]}"
  fi
}

install_host() {
  local shared_before
  require_ready_host
  require_ssh_access
  changing=false
  was_active=()
  moved=()
  scratch=$(mktemp -d)
  trap finish_install EXIT

  install -d -o root -g root -m 0755 "$proxy_dir" "$routes_dir"
  install_packages

  # Checked before anything that is running changes.
  HOME=$scratch "$caddy_binary" validate --config "$here/caddy.json" >"$scratch/caddy" 2>&1 || {
    cat "$scratch/caddy" >&2
    fail "caddy refuses caddy.json; the preview servers were not changed"
  }
  accepts_firewall || fail "the kernel refuses firewall.nft; the preview servers were not changed"

  add_accounts
  remember_host
  changing=true
  shared_before=$(shared_files_now)
  install_library
  install_files
  install -d -o root -g "$instance_user" -m 0750 "$instances_dir"
  install -d -o root -g root -m 0700 "$instance_env_dir" "$sites_dir" "$uploads_dir"
  systemctl daemon-reload
  load_firewall || fail "$firewall_service did not load the rules"
  systemctl enable --quiet --now "$firewall_timer"
  systemctl try-restart "systemd-journald@$journal_namespace.service"

  if [ "$(shared_port_now)" = "$public_port" ]; then
    set_shared_port "$shared_port"
  elif [ "$(shared_files_now)" != "$shared_before" ] || ! systemctl is-active --quiet "$shared_service"; then
    restart_unit "$shared_service"
  fi
  answers_on "$shared_port" || fail "$shared_service did not answer on port $shared_port"
  place_instances
  systemctl enable --quiet "$proxy_service"
  restart_unit "$proxy_service" || fail "$proxy_service did not start"
  answers_on "$public_port" || fail "$proxy_service did not reach the shared preview"
  changing=false

  remove_nginx
  echo "proxy on 127.0.0.1:$public_port, shared preview on 127.0.0.1:$shared_port, pull requests under $instances_dir"
  [ -s "$deploy_keys" ] || echo "no key can log in to $deploy_user yet; add one with bootstrap-host.sh authorize"
}

# Prints the authorized_keys files of every other account.
other_key_files() {
  local home
  getent passwd | cut -d : -f 6 | sort -u | while IFS= read -r home; do
    [ "$home" != "$deploy_home" ] || continue
    find "$home/.ssh" -maxdepth 1 -name 'authorized_keys*' -type f 2>/dev/null || true
  done
}

authorize_key() {
  local line
  local key
  local rest
  local file
  id "$deploy_user" >/dev/null 2>&1 || fail "user $deploy_user does not exist; run install first"
  require_ssh_access
  IFS= read -r line || [ -n "${line-}" ] || fail "stdin has no key"
  [[ $line != *PRIVATE* ]] || fail "that is a private key; it must not leave where it was made. Send the .pub file"
  rest=$(head -c 1)
  [ -z "$rest" ] || fail "stdin must be one public key on one line"
  [[ $line =~ ^ssh-ed25519\ ([A-Za-z0-9+/]+=*)(\ .*)?$ ]] || fail "stdin must be one line that starts with ssh-ed25519"
  key=${BASH_REMATCH[1]}
  ssh-keygen -l -f - <<<"ssh-ed25519 $key" >/dev/null || fail "ssh-keygen refuses the key"
  while IFS= read -r file; do
    ! grep -Fq -- "$key" "$file" || fail "$file already accepts this key, for more than previews; make a new one"
  done < <(other_key_files)
  printf 'restrict,command="%s" ssh-ed25519 %s %s\n' "$library_dir/ssh-gateway.sh" "$key" "$deploy_user" >"$deploy_keys.new"
  chmod 0644 "$deploy_keys.new"
  mv "$deploy_keys.new" "$deploy_keys"
  echo "only this key can log in to $deploy_user now:"
  ssh-keygen -l -f "$deploy_keys"
}

remove_packages() {
  local -a packages
  if [ -s "$installed_packages" ]; then
    mapfile -t packages < <(sort -u "$installed_packages")
    # dpkg refuses a package that something installed later depends on. apt would remove both.
    DEBIAN_FRONTEND=noninteractive dpkg --purge "${packages[@]}" ||
      say "some of these packages stay, because others need them: ${packages[*]}"
  fi
  [ -x /usr/sbin/nginx ] || systemctl unmask --quiet nginx.service
  [ ! -x "$caddy_binary" ] || return 0
  systemctl unmask --quiet "${caddy_package_services[@]}"
  if [ -e "$added_caddy_account" ] && id caddy >/dev/null 2>&1; then
    userdel caddy
    rm -rf /var/lib/caddy
  fi
}

remove_firewall() {
  if [ -x "$nft_binary" ] && "$nft_binary" list table inet "$firewall_table" >/dev/null 2>&1; then
    "$nft_binary" delete table inet "$firewall_table"
  fi
}

remove_account() {
  id "$1" >/dev/null 2>&1 || return 0
  # userdel refuses while a login of a moment ago still has a process.
  for _ in $(seq 1 20); do
    if ! pgrep -u "$1" >/dev/null; then
      break
    fi
    loginctl terminate-user "$1" 2>/dev/null || true
    pkill -KILL -u "$1" || true
    sleep 0.5
  done
  userdel "$1"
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
  # From here on no workflow can start another change.
  rm -f "$deploy_keys" "$sudo_rule"
  # Takes the lock itself, once for each pull request.
  for pr_number in $(bash "$here/preview-host.sh" list); do
    bash "$here/preview-host.sh" remove "$pr_number" ||
      fail "pull request $pr_number could not be removed; the proxy and the shared preview were not changed"
  done
  take_host_lock
  left=$(instances_in "$instance_env_dir")
  [ -z "$left" ] || fail "pull request $left was deployed meanwhile; stop the preview workflow and run this again"

  if [ -e "$unit_dir/$proxy_service" ]; then
    systemctl disable --quiet --now "$proxy_service"
  fi
  rm -rf "$unit_dir/$shared_service.d"
  systemctl daemon-reload
  if [ "$(shared_port_now)" != "$public_port" ]; then
    set_shared_port "$public_port"
  fi
  answers_on "$public_port" || fail "the shared preview does not answer on port $public_port; look at journalctl -u $shared_service"

  if [ -e "$unit_dir/$firewall_timer" ]; then
    systemctl disable --quiet --now "$firewall_timer"
  fi
  remove_firewall
  remove_journal
  rm -f "${host_files[@]}"
  rm -rf "$library_dir"
  systemctl daemon-reload
  rm -rf "$instances_dir" "$instance_env_dir" "$sites_dir" "$uploads_dir" "$deploy_home"
  remove_account "$instance_user"
  remove_account "$deploy_user"
  remove_packages
  rm -rf "$proxy_dir"
  echo "shared preview on 127.0.0.1:$public_port, without the proxy, the pull requests and the deploy account"
}

[ "$#" -eq 1 ] || usage
[ "$(id -u)" -eq 0 ] || fail "run this as root on the preview host"
case $1 in
  check) check_host ;;
  install)
    take_host_lock
    install_host
    ;;
  authorize)
    take_host_lock
    authorize_key
    ;;
  undo) undo_host ;;
  *) usage ;;
esac
