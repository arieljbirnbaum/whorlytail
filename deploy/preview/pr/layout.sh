# shellcheck shell=bash disable=SC2034
# Names, paths and ports of the pull request instances. Source this file; do not run it.
# The runner, the host scripts and the checks all read them from here.

preview_user=whorlytail-preview
preview_root=/srv/whorlytail-preview
shared_binary=$preview_root/app/bin/whorlytail-server
shared_config=$preview_root/app/config.yaml
shared_env=/etc/whorlytail-preview/server.env
shared_service=whorlytail-preview.service

public_port=8711
shared_port=8712

proxy_service=whorlytail-preview-proxy.service
proxy_dir=/etc/whorlytail-preview-proxy
routes_dir=$proxy_dir/routes
proxy_files=(nginx.conf pull-request-route.conf)

instances_dir=$preview_root/prs
instance_env_dir=/etc/whorlytail-preview/prs
sites_dir=$preview_root/sites
instance_unit=whorlytail-preview-pr@.service
instance_slice=whorlytail-preview-prs.slice
unit_files=("$proxy_service" "$instance_unit" "$instance_slice")
unit_dir=/etc/systemd/system
lock_dir=/run/whorlytail-preview-prs
lock_wait_seconds=600
instance_limit=8
first_instance_port=18000
instance_port_count=1000

require_pr_number() {
  if [[ ! ${1-} =~ ^[1-9][0-9]{0,8}$ ]]; then
    echo "${0##*/}: PR_NUMBER must be a positive integer" >&2
    exit 2
  fi
}

instance_port() {
  printf '%s\n' "$((first_instance_port + $1 % instance_port_count))"
}

instance_dir() {
  printf '%s\n' "$instances_dir/pr-$1"
}

instance_binary() {
  printf '%s\n' "$instances_dir/pr-$1/bin/whorlytail-server"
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

instance_route() {
  printf '%s\n' "$routes_dir/pr-$1.conf"
}

render_route() {
  cat <<ROUTE
location /r/pr-$1/ {
    include $proxy_dir/pull-request-route.conf;
    proxy_pass http://127.0.0.1:$(instance_port "$1")/;
}
ROUTE
}

# The shared preview's settings, with this instance's own port, databases and config file.
render_instance_env() {
  local pr_number=$1
  local shared_env_file=$2
  local directory
  directory=$(instance_dir "$pr_number")
  grep -Ev '^(WHORLYTAIL_PORT|WHORLYTAIL_ACCOUNTS_DB|WHORLYTAIL_TENANTS_DIR|WHORLYTAIL_CONFIG)=' "$shared_env_file"
  cat <<ENV
WHORLYTAIL_PORT=$(instance_port "$pr_number")
WHORLYTAIL_ACCOUNTS_DB=$directory/data/accounts.sqlite
WHORLYTAIL_TENANTS_DIR=$directory/data/tenants
WHORLYTAIL_CONFIG=$directory/config.yaml
ENV
}

# The [Service] settings of the instance unit that confine a process, one per line, for a
# command that has to run the pull request's binary beside its server.
instance_sandbox() {
  local pr_number=$1
  local unit_file=$2
  sed -n '/^\[Service\]/,/^\[Install\]/p' "$unit_file" |
    grep -E '^[A-Za-z]+=' |
    grep -Ev '^(Type|ExecStart|Restart|RestartSec)=' |
    sed "s/%i/$pr_number/g"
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

# Refuses a pull request that has no free slot or whose port another one holds.
require_free_slot() {
  local pr_number=$1
  local env_dir=$2
  local port
  local other
  local -a others=()
  port=$(instance_port "$pr_number")
  while IFS= read -r other; do
    [ "$other" = "$pr_number" ] || others+=("$other")
  done < <(instances_in "$env_dir")
  for other in "${others[@]}"; do
    if [ "$(instance_port "$other")" = "$port" ]; then
      echo "${0##*/}: port $port of pull request $pr_number belongs to pull request $other; close that one first" >&2
      return 1
    fi
  done
  if [ "${#others[@]}" -ge "$instance_limit" ]; then
    echo "${0##*/}: $instance_limit pull requests already have an instance (${others[*]}); close one of them first" >&2
    return 1
  fi
}
