# shellcheck shell=bash disable=SC2034
# Names, paths and ports of the preview host. Source this file; do not run it.
# The runner, the host scripts and the checks all read them from here.

preview_user=whorlytail-preview
instance_user=whorlytail-preview-pr
deploy_user=whorlytail-preview-deploy
deploy_home=/var/lib/whorlytail-preview-deploy
deploy_keys=$deploy_home/.ssh/authorized_keys
preview_root=/srv/whorlytail-preview
shared_binary=$preview_root/app/bin/whorlytail-server
shared_config=$preview_root/app/config.yaml
shared_env=/etc/whorlytail-preview/server.env
shared_service=whorlytail-preview.service
shared_accounts_db=$preview_root/data/accounts.sqlite
shared_tenants_dir=$preview_root/data/tenants

public_port=8711
shared_port=8712

proxy_service=whorlytail-preview-proxy.service
proxy_dir=/etc/whorlytail-preview-proxy
routes_dir=$proxy_dir/routes
firewall_service=whorlytail-preview-firewall.service
firewall_timer=whorlytail-preview-firewall.timer
firewall_table=whorlytail_preview

instances_dir=$preview_root/prs
instance_env_dir=/etc/whorlytail-preview/prs
sites_dir=$preview_root/sites
instance_unit=whorlytail-preview-pr@.service
instance_slice=whorlytail-preview-prs.slice
unit_dir=/etc/systemd/system
journal_namespace=whorlytail-preview-prs
shared_unit=$unit_dir/$shared_service
sudo_rule=/etc/sudoers.d/whorlytail-preview-deploy

# The root-owned copy of the scripts, the only code that the deploy account can have run as root.
library_dir=/usr/local/lib/whorlytail-preview
# From the root of the repository. The host has them all in library_dir, by their file names.
library_sources=(
  deploy/preview/pr/layout.sh
  deploy/preview/pr/preview-host.sh
  deploy/preview/pr/ssh-gateway.sh
  deploy/preview/pr/caddy.json
  deploy/preview/pr/firewall.nft
  deploy/preview/pr/confine.conf
  deploy/preview/pr/whorlytail-preview-deploy
  deploy/preview/pr/whorlytail-preview-proxy.service
  deploy/preview/pr/whorlytail-preview-firewall.service
  deploy/preview/pr/whorlytail-preview-firewall.timer
  deploy/preview/pr/whorlytail-preview-pr@.service
  deploy/preview/pr/whorlytail-preview-prs.slice
  deploy/preview/pr/journald@whorlytail-preview-prs.conf
  deploy/preview/seed-fixtures.py
  deploy/preview/verify-cookie-localhost.py
  deploy/server/refuse-old-schema-with-accounts.py
  deploy/server/whorlytail-server.service.template
  deploy/server/server.env.template
)
# Each is a copy of the file of the same name in library_dir.
host_files=(
  "$proxy_dir/caddy.json"
  "$proxy_dir/firewall.nft"
  "$unit_dir/$proxy_service"
  "$unit_dir/$firewall_service"
  "$unit_dir/$firewall_timer"
  "$unit_dir/$instance_unit"
  "$unit_dir/$instance_slice"
  "/etc/systemd/journald@$journal_namespace.conf"
  "$unit_dir/$shared_service.d/confine.conf"
  "$sudo_rule"
)
lock_dir=/run/whorlytail-preview-prs
lock_wait_seconds=600
# The pull request's binary issues the invite while the lock is held.
invite_limit_seconds=30
ready_attempts=60
instance_limit=8
data_limit_bytes=$((256 * 1024 * 1024))
# For the server binary and for the built client, each.
upload_limit_bytes=$((128 * 1024 * 1024))
config_limit_bytes=$((64 * 1024))
upload_limit_seconds=300
# How many uploads may be on the disk before they are checked.
upload_slots=4
uploads_dir=$preview_root/uploads
# An instance keeps the port that it got from this pool until it is removed.
first_slot=18001
last_slot=18050
demo_username=demo
demo_time_zone=Europe/Berlin
seed_limit_seconds=600

require_pr_number() {
  if [[ ! ${1-} =~ ^[1-9][0-9]{0,8}$ ]]; then
    echo "${0##*/}: PR_NUMBER must be a positive integer" >&2
    exit 2
  fi
}

is_slot() {
  [[ $1 =~ ^[1-9][0-9]{4}$ ]] && [ "$1" -ge "$first_slot" ] && [ "$1" -le "$last_slot" ]
}

# Prints the port in the settings of a pull request's instance, or nothing. That file is the only
# record of who has which port.
instance_port() {
  local env_file=$2/pr-$1.env
  [ -e "$env_file" ] || return 0
  sed -n 's/^WHORLYTAIL_PORT=//p' "$env_file"
}

is_listening() {
  [ -n "$(ss -Hltn "sport = :$1")" ]
}

# Prints the port for a pull request: the one it has, or else a free one.
choose_slot() {
  local pr_number=$1
  local env_dir=$2
  local own
  local other
  local slot
  local -a others=()
  local taken=" "
  own=$(instance_port "$pr_number" "$env_dir")
  while IFS= read -r other; do
    [ "$other" != "$pr_number" ] || continue
    others+=("$other")
    taken+="$(instance_port "$other" "$env_dir") "
  done < <(instances_in "$env_dir")
  if [ "${#others[@]}" -ge "$instance_limit" ]; then
    echo "${0##*/}: $instance_limit pull requests already have an instance (${others[*]}); close one of them first" >&2
    return 1
  fi
  if is_slot "$own" && [[ $taken != *" $own "* ]] &&
    { systemctl is-active --quiet "$(instance_service "$pr_number")" || ! is_listening "$own"; }; then
    printf '%s\n' "$own"
    return
  fi
  for slot in $(seq "$first_slot" "$last_slot"); do
    if [[ $taken != *" $slot "* ]] && ! is_listening "$slot"; then
      printf '%s\n' "$slot"
      return
    fi
  done
  echo "${0##*/}: every port from $first_slot to $last_slot is in use" >&2
  return 1
}

instance_dir() {
  printf '%s\n' "$instances_dir/pr-$1"
}

instance_binary() {
  printf '%s\n' "$instances_dir/pr-$1/bin/whorlytail-server"
}

# The filesystem that holds the databases. Its size is the limit.
instance_data_image() {
  printf '%s\n' "$instances_dir/pr-$1/data.img"
}

instance_data_mount() {
  systemd-escape --path --suffix=mount "$instances_dir/pr-$1/data"
}

instance_drop_in() {
  printf '%s\n' "$unit_dir/whorlytail-preview-pr@$1.service.d/port.conf"
}

render_drop_in() {
  cat <<DROP_IN
[Service]
SocketBindAllow=ipv4:tcp:$1
DROP_IN
}

render_data_mount() {
  cat <<MOUNT
[Unit]
Description=Databases of the Whorlytail preview server for pull request $1

[Mount]
What=$(instance_data_image "$1")
Where=$(instance_dir "$1")/data
Type=ext4
Options=loop,nodev,nosuid,noexec
MOUNT
}

instance_env() {
  printf '%s\n' "$instance_env_dir/pr-$1.env"
}

instance_password() {
  printf '%s\n' "$instance_env_dir/pr-$1.demo-password"
}

instance_service() {
  printf '%s\n' "whorlytail-preview-pr@$1.service"
}

# The built web client of the pull request, kept so that every publish can include it.
instance_site() {
  printf '%s\n' "$sites_dir/pr-$1.tar.gz"
}

# The proxy sends /r/pr-N/ to PORT while the file routes_dir/pr-N.PORT exists.
add_route() {
  local pr_number=$1
  local slot=$2
  remove_route "$pr_number"
  remove_routes_to "$slot"
  install -o root -g root -m 0644 /dev/null "$routes_dir/pr-$pr_number.$slot"
}

# A route that a cut off removal left behind would lead to the next instance with that port.
remove_routes_to() {
  [ -d "$routes_dir" ] || return 0
  find "$routes_dir" -maxdepth 1 -name "pr-*.$1" -delete
}

remove_route() {
  [ -d "$routes_dir" ] || return 0
  find "$routes_dir" -maxdepth 1 -name "pr-$1.*" -delete
}

# The shared preview's settings, with this instance's own port, databases and config file.
render_instance_env() {
  local pr_number=$1
  local slot=$2
  local shared_env_file=$3
  local directory
  directory=$(instance_dir "$pr_number")
  grep -Ev '^(WHORLYTAIL_PORT|WHORLYTAIL_ACCOUNTS_DB|WHORLYTAIL_TENANTS_DIR|WHORLYTAIL_CONFIG)=' "$shared_env_file"
  cat <<ENV
WHORLYTAIL_PORT=$slot
WHORLYTAIL_ACCOUNTS_DB=$directory/data/accounts.sqlite
WHORLYTAIL_TENANTS_DIR=$directory/data/tenants
WHORLYTAIL_CONFIG=$directory/config.yaml
ENV
}

# The shared preview's unit, from the template that production's is made from.
render_shared_unit() {
  sed \
    -e "s,@SERVICE_USER@,$preview_user," \
    -e "s,@SERVICE_GROUP@,$preview_user," \
    -e "s,@SERVICE_REQUIRES@,local-fs.target," \
    -e "s,@SERVICE_AFTER@,local-fs.target," \
    -e "s,@SERVICE_REQUIRES_MOUNTS@,$preview_root/app $preview_root/data," \
    -e "s,@SERVICE_READ_WRITE_PATHS@,$preview_root/data," \
    -e "s,@ENV_FILE@,$shared_env," \
    -e "s,@BINARY_PATH@,$shared_binary," \
    "$1"
}

# The [Service] settings that confine a process of these unit files, one per line, for a command
# that has to run the same binary beside its server.
unit_sandbox() {
  sed -n '/^\[Service\]/,/^\[Install\]/p' "$@" |
    grep -E '^[A-Za-z]+=' |
    grep -Ev '^(Type|ExecStart|Restart|RestartSec)='
}

instance_sandbox() {
  unit_sandbox "$2" | sed "s/%i/$1/g"
}

# One checksum over all of library_sources. The runner sends its own, and the host compares it.
# With an empty DIRECTORY the files are where the repository has them.
library_digest() {
  local repository=$1
  local directory=$2
  local source
  for source in "${library_sources[@]}"; do
    if [ -n "$directory" ]; then
      sha256sum <"$directory/${source##*/}" || return 1
    else
      sha256sum <"$repository/$source" || return 1
    fi
  done | sha256sum | cut -d ' ' -f 1
}

# Asks the kernel as well, because systemd does nothing for a unit that it takes to be active.
load_firewall() {
  systemctl start "$firewall_service" &&
    /usr/sbin/nft list table inet "$firewall_table" >/dev/null
}

# One change at a time: the slots, the ports and the proxy are shared by every pull request.
# The lock ends with the process.
take_host_lock() {
  install -d -o root -g root -m 0700 "$lock_dir"
  exec 9>"$lock_dir/lock"
  if ! flock -w "$lock_wait_seconds" 9; then
    echo "${0##*/}: another change to the pull request previews is still running" >&2
    return 1
  fi
}

# Prints the number of each pull request in ENV_DIR that has an instance.
instances_in() {
  local env_file
  local name
  for env_file in "$1"/pr-*.env; do
    [ -e "$env_file" ] || continue
    name=${env_file##*/pr-}
    printf '%s\n' "${name%.env}"
  done
}

wait_until_ready() {
  local pr_number=$1
  local slot=$2
  local service
  service=$(instance_service "$pr_number")
  for _ in $(seq 1 "$ready_attempts"); do
    if curl -s -o /dev/null --max-time 2 -X OPTIONS "http://127.0.0.1:$slot/rpc"; then
      systemctl is-active --quiet "$service"
      return
    fi
    sleep 0.5
  done
  return 1
}
