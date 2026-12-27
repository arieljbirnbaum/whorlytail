#!/usr/bin/env bash
# Run the pull request preview scripts against this machine as if it were the preview host.
#   deploy/preview/pr/check-live.sh SERVER_BINARY [NGINX_CHECKOUT]
# With NGINX_CHECKOUT, check-migration.sh first moves the host there from that version and undoes it.
# For a disposable machine only, such as a CI runner: it installs packages, users and units.
# Needs systemd, passwordless sudo and ansible-core of Ubuntu. Talks to itself over SSH the way a workflow does.
set -euo pipefail

if [ "$#" -lt 1 ] || [ "$#" -gt 2 ] || [ ! -x "$1" ]; then
  echo "usage: check-live.sh SERVER_BINARY [NGINX_CHECKOUT]" >&2
  exit 2
fi
if [ -z "${CI-}" ]; then
  echo "check-live.sh: this changes the machine it runs on; set CI=true on a disposable one" >&2
  exit 2
fi

here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/../../.." && pwd)
# shellcheck source-path=SCRIPTDIR source=layout.sh
. "$here/layout.sh"

work=$(mktemp -d)
cleanup() {
  jobs -p | xargs -r kill 2>/dev/null || true
  rm -rf "$work"
}
trap cleanup EXIT

expect() {
  local label=$1
  shift
  if ! "$@"; then
    echo "check-live.sh: failed: $label" >&2
    exit 1
  fi
  echo "ok: $label"
}

expect_refusal() {
  local label=$1
  local message=$2
  shift 2
  if "$@" >"$work/refusal" 2>&1; then
    echo "check-live.sh: $label was accepted" >&2
    exit 1
  fi
  if ! grep -Fq "$message" "$work/refusal"; then
    cat "$work/refusal" >&2
    echo "check-live.sh: $label was refused for another reason" >&2
    exit 1
  fi
  echo "ok: $label is refused"
}

# Runs a playbook of the scripts in DIRECTORY.
play() {
  local directory=$1
  local playbook=$2
  shift 2
  (cd "$directory/host" && /usr/bin/ansible-playbook "$playbook.yml" "$@")
}

# For a playbook that must work: its whole output only when it does not.
play_well() {
  if ! play "$@" >"$work/play" 2>&1; then
    cat "$work/play" >&2
    echo "check-live.sh: ${*:2} failed" >&2
    exit 1
  fi
  echo "ok: ${*:2} works, $(grep -o 'changed=[0-9]*' "$work/play")"
}

says_ready() {
  grep -Eq 'this host is ready for install' "$work/play"
}

status_of() {
  curl -s -o /dev/null -w '%{http_code}' --max-time 10 -X OPTIONS "http://127.0.0.1:$public_port$1/rpc" || true
}

answers() {
  [ "$(status_of "$1")" = "200" ] || [ "$(status_of "$1")" = "204" ]
}

is_missing() {
  [ "$(status_of "$1")" = "404" ]
}

unit_state() {
  systemctl show --property "$1" --value "$2"
}

# Runs a shell command before each start of the shared preview.
before_shared_start() {
  sudo mkdir -p "/run/systemd/system/$shared_service.d"
  printf '[Service]\nExecStartPre=/bin/sh -c "%s"\n' "$1" |
    sudo tee "/run/systemd/system/$shared_service.d/check.conf" >/dev/null
  sudo systemctl daemon-reload
}

start_shared_as_before() {
  sudo rm -r "/run/systemd/system/$shared_service.d"
  sudo systemctl daemon-reload
}

accepts_connection() {
  timeout 5 bash -c ": <>/dev/tcp/$1/$2"
}

has_firewall() {
  sudo nft list table inet "$firewall_table" >/dev/null
}

absent() {
  ! sudo test -e "$1"
}

# Runs a program as the deploy account, past the gateway.
as_deploy_account() {
  sudo -u "$deploy_user" -- "$@"
}

# Sends the gateway exactly this command line.
ask_gateway() {
  ssh -i "$SSH_IDENTITY_FILE" -o "UserKnownHostsFile=$SSH_KNOWN_HOSTS_FILE" -o StrictHostKeyChecking=yes \
    -o IdentitiesOnly=yes -o BatchMode=yes -o ConnectTimeout=20 "$deploy_user@$SSH_HOST" "$@" </dev/null
}

# What nothing in this check may change.
production_state() {
  systemctl show --property MainPID,NRestarts,ActiveEnterTimestampMonotonic,FragmentPath,DropInPaths whorlytail-server.service
  sudo find /srv/whorlytail /etc/whorlytail /etc/systemd/system/whorlytail-server.service \
    -printf '%p %y %m %u %g %T@ ' -type f -exec sha256sum {} ';' -o -printf '\n' | sort
}

# Starts PLAYBOOK of DIRECTORY and returns while the shared preview waits in the shell command WAIT.
start_playbook() {
  local directory=$1
  local playbook=$2
  before_shared_start "$3"
  play "$directory" "$playbook" >"$work/interrupted" 2>&1 &
  playing=$!
  for _ in $(seq 1 600); do
    [ "$(unit_state SubState "$shared_service")" != "start-pre" ] || break
    sleep 0.1
  done
  expect "$playbook is under way" test "$(unit_state SubState "$shared_service")" = "start-pre"
  expect "and has changed the host" sudo test -e "$library_dir"
  # Its workers have the same command line.
  playbook_pid=$(pgrep -o -f "^/usr/bin/python3 /usr/bin/ansible-playbook $playbook.yml")
}

must_have_failed() {
  if wait "$playing"; then
    echo "check-live.sh: an interrupted playbook reported success" >&2
    exit 1
  fi
}

# A guard ends shortly after its playbook, or after it has put the host back.
wait_for_guards() {
  for _ in $(seq 1 1200); do
    [ -n "$(systemctl list-units --all --no-legend 'whorlytail-preview-guard-*')" ] || return 0
    sleep 0.1
  done
  echo "check-live.sh: a guard does not end" >&2
  exit 1
}

# Stops the playbook with SIGNAL, and waits until the host is back.
interrupt_playbook() {
  start_playbook "$2" "$3" "$4"
  sudo kill "-$1" "$playbook_pid"
  must_have_failed
  wait_for_guards
  expect "the host has finished going back after $1" absent "$snapshot_dir"
  expect "no task of the playbook is left" test -z "$(systemctl list-units --all --no-legend 'whorlytail-preview-playbook-*')"
  start_shared_as_before
}

# Ends the playbook and everything that could put the host back, as a loss of power does.
cut_off_playbook() {
  start_playbook "$@"
  sudo systemctl kill --signal KILL "whorlytail-preview-guard-$playbook_pid.service"
  sudo systemctl kill --signal KILL "whorlytail-preview-playbook-$playbook_pid.scope"
  must_have_failed
  expect "the host is in the middle of the change" sudo test -e "$snapshot_dir"
  start_shared_as_before
}

demo_can_log_in() {
  printf '%s\n' "$DEMO_PASSWORD" |
    python3 "$here/../verify-cookie-localhost.py" "http://127.0.0.1:$1" "$site_origin" demo >/dev/null
}

is_undone() {
  # undo also removed the nft command, unless the host had it before.
  command -v nft >/dev/null || sudo DEBIAN_FRONTEND=noninteractive apt-get install -y nftables >/dev/null
  expect "the firewall is gone" test -z "$(sudo nft list tables | grep "$firewall_table" || true)"
  expect "the shared preview answers without the proxy" answers ""
  expect "it has its first settings" sudo grep -qx "WHORLYTAIL_PORT=$public_port" "$shared_env"
  for path in "$proxy_dir" "$instances_dir" "$instance_env_dir" "$sites_dir" "$uploads_dir" "$library_dir" \
    "$deploy_home" "$unit_dir/$shared_service.d" "${host_files[@]#* }" "${shared_units[@]:1}"; do
    expect "$path is gone" absent "$path"
  done
  expect "no instance is running" test -z "$(systemctl list-units --all --no-legend 'whorlytail-preview-pr@*')"
  for account in "$instance_user" "$deploy_user" caddy; do
    expect "the user $account is gone" test -z "$(getent passwd "$account" || true)"
  done
  expect "the caddy package is gone" absent /usr/bin/caddy
  expect "and its services are not masked" absent /etc/systemd/system/caddy.service
  expect "no data filesystem is attached" test -z "$(sudo losetup --list --noheadings --output BACK-FILE | grep "^$instances_dir/" || true)"
  expect "the instances' journal is gone" test -z "$(sudo find /var/log/journal /run/log/journal -name "*.$journal_namespace" 2>/dev/null)"
}
echo "== a host with production and the shared preview server =="
command -v sshd >/dev/null || [ -x /usr/sbin/sshd ] || sudo DEBIAN_FRONTEND=noninteractive apt-get install -y openssh-server
sudo systemctl start ssh
mkdir -p "$HOME/.ssh"
chmod 700 "$HOME/.ssh"
ssh-keygen -q -t ed25519 -N '' -f "$work/admin-key"
ssh-keygen -q -t ed25519 -N '' -f "$work/key"
cat "$work/admin-key.pub" >>"$HOME/.ssh/authorized_keys"
chmod 600 "$HOME/.ssh/authorized_keys"
ssh-keyscan -T 10 127.0.0.1 >"$work/known_hosts" 2>/dev/null
export SSH_HOST=127.0.0.1 SSH_PORT=22 SSH_USER
SSH_USER=$(id -un)
export SSH_IDENTITY_FILE=$work/admin-key SSH_KNOWN_HOSTS_FILE=$work/known_hosts

sudo install -d -o root -g root -m 0755 /srv/whorlytail /srv/whorlytail/app /srv/whorlytail/data /etc/whorlytail
echo KIND=production | sudo tee /srv/whorlytail/app/index.html /srv/whorlytail/data/accounts.sqlite /etc/whorlytail/server.env >/dev/null
sudo tee /etc/systemd/system/whorlytail-server.service >/dev/null <<'UNIT'
[Service]
DynamicUser=yes
EnvironmentFile=/etc/whorlytail/server.env
ReadWritePaths=/srv/whorlytail/data
ExecStart=/usr/bin/python3 -m http.server --bind ::1 --directory /srv/whorlytail/app 8710
ExecStartPost=+/usr/bin/systemd-run --unit whorlytail-production-v4 --collect /usr/bin/python3 -m http.server --bind 127.0.0.1 --directory /srv/whorlytail/app 8710
UNIT
sudo systemctl daemon-reload
sudo systemctl start whorlytail-server.service
sleep 2
for address in 127.0.0.1 ::1; do
  expect "a stand-in for production answers on $address" accepts_connection "$address" 8710
done
production_state >"$work/production"

site_origin=https://preview.test
server_name=preview.test
sudo useradd --system --user-group --no-create-home --shell /usr/sbin/nologin "$preview_user"
sudo install -d -o root -g root -m 0755 "$preview_root"
sudo install -d -o "$preview_user" -g "$preview_user" -m 0750 "$preview_root/data"

mkdir "$work/artifact"
cp "$1" "$work/artifact/whorlytail-server"
(cd "$work/artifact" && sha256sum whorlytail-server >whorlytail-server.sha256)
env \
  SERVICE_USER="$preview_user" SERVICE_GROUP="$preview_user" SERVICE_NAME="${shared_service%.service}" \
  APP_DIR="$preview_root/app" BIN_DIR="$preview_root/app/bin" BINARY_PATH="$shared_binary" \
  ENV_DIR="$(dirname "$shared_env")" ENV_FILE="$shared_env" SYSTEMD_UNIT="$shared_unit" \
  SERVICE_REQUIRES=local-fs.target SERVICE_AFTER=local-fs.target \
  SERVICE_REQUIRES_MOUNTS="$preview_root/app $preview_root/data" SERVICE_READ_WRITE_PATHS="$preview_root/data" \
  WHORLYTAIL_PORT="$public_port" WHORLYTAIL_ACCOUNTS_DB="$shared_accounts_db" \
  WHORLYTAIL_TENANTS_DIR="$shared_tenants_dir" WHORLYTAIL_SERVER_NAME="$server_name" \
  WHORLYTAIL_ALLOWED_ORIGIN="$site_origin" WHORLYTAIL_CONFIG="$shared_config" \
  WHORLYTAIL_CONFIG_SOURCE="$root/deploy/preview/config.yaml" \
  "$root/deploy/server/deploy.sh" "$work/artifact/whorlytail-server" \
  "$(cut -d ' ' -f 1 "$work/artifact/whorlytail-server.sha256")"
expect "the shared preview answers before the bootstrap" answers ""
render_shared_unit "$root/deploy/server/whorlytail-server.service.template" >"$work/shared-unit"
expect "deploy.sh and install make the same unit of the template" cmp "$work/shared-unit" "$shared_unit"
DEMO_PASSWORD=$(python3 -c 'import secrets; print(secrets.token_urlsafe(24))')
export DEMO_PASSWORD

# A copy whose files the checks change.
mkdir "$work/other"
cp -R "$root/deploy" "$work/other/deploy"
other=$work/other/deploy/preview/pr

if [ "$#" -eq 2 ]; then
  # shellcheck source-path=SCRIPTDIR source=check-migration.sh
  . "$here/check-migration.sh" "$2"
fi

echo "== a host that never had the proxy: a dry run, a failure, an interruption, and for real =="
play_well "$here" install --check --diff
expect "the dry run finds the host ready" says_ready
expect "the dry run changed nothing" absent "$library_dir"
sed 's,InaccessiblePaths=.*,InaccessiblePaths=-/srv/whorlytail,' "$here/confine.conf" >"$other/confine.conf"
expect_refusal "a confinement that leaves out settings of production" "uses /etc/whorlytail/server.env" \
  play "$other" install --check
cp "$here/confine.conf" "$other/confine.conf"
# shellcheck disable=SC2016 # systemd expands it
before_shared_start 'test ${WHORLYTAIL_PORT} != '"$shared_port"
expect_refusal "a shared preview that does not start on its new port" "The shared preview is back on port $public_port" \
  play "$here" install
expect "the shared preview answers after the failure" answers ""
# shellcheck disable=SC2016
interrupt_playbook TERM "$here" install 'test ${WHORLYTAIL_PORT} = '"$public_port"' || sleep 20'
expect "the shared preview answers after the interruption" answers ""
expect "nothing of the interrupted install is left" absent "$library_dir"
play_well "$here" install
play_well "$here" install
expect "another install changes nothing" grep -q 'changed=0 ' "$work/play"
expect "the shared preview answers through Caddy" answers ""
expect "nothing listens on ports 80 and 2019 for caddy" test -z "$(sudo ss -Hltn 'sport = :80 or sport = :2019')"

echo "== an update of the installed scripts: a failure, an interruption, a kill, and for real =="
installed_now() {
  sudo cat "$library_dir/preview-host.sh" "$unit_dir/$proxy_service" "$proxy_dir/caddy.json" | sha256sum
}
sudo "$library_dir/preview-host.sh" deploy 7 shared
sudo "$library_dir/preview-host.sh" deploy 121 shared
cp -RL "$library_dir" "$work/library-before"
installed_before=$(installed_now)
still_works() {
  expect "the shared preview answers" answers ""
  expect "pull request 7 does too" answers /r/pr-7
  expect "pull request 121 does too" answers /r/pr-121
  expect "with the port it had" test "$(sudo cat "$(instance_drop_in 121)")" = "$(render_drop_in 18002)"
}
echo "# changed" >>"$other/preview-host.sh"
sed 's,^ExecStart=.*,ExecStart=/bin/false,' "$here/$proxy_service" >"$other/$proxy_service"
expect_refusal "a proxy that does not start" "'Wait until port $public_port answers' failed, see above. The previous proxy" \
  play "$other" install
expect "the scripts are the ones from before" test "$(installed_now)" = "$installed_before"
still_works
sed 's/^Description=.*/&, changed/' "$here/$proxy_service" >"$other/$proxy_service"
# A changed confinement restarts the shared preview, which is where the next two wait.
echo "# changed" >>"$other/confine.conf"
when_changed='grep -q changed /etc/systemd/system/whorlytail-preview.service.d/confine.conf && sleep 20 || true'
interrupt_playbook INT "$other" install "$when_changed"
expect "the scripts are the ones from before the interruption" test "$(installed_now)" = "$installed_before"
still_works
interrupt_playbook KILL "$other" install "$when_changed"
expect "the scripts are the ones from before the kill" test "$(installed_now)" = "$installed_before"
still_works
cut_off_playbook "$other" install "$when_changed"
expect_refusal "a preview command after a loss of power" "was cut off" sudo "$library_dir/preview-host.sh" list
expect_refusal "a dry run after a loss of power" "was cut off" play "$here" install --check
play_well "$other" install
expect "the next install first puts back what was there" grep -q "rolled back" "$work/play"
still_works
expect "the scripts are the changed ones" test "$(installed_now)" != "$installed_before"
expect "no other copy of them is left" test "$(find "$(dirname "$library_dir")" -maxdepth 1 -name "${library_dir##*/}-*" | wc -l)" = 1
expect_refusal "a deploy with the scripts from before" "is missing or out of date" sudo "$work/library-before/preview-host.sh" deploy 7 shared
play_well "$here" install
still_works
sudo mv "$routes_dir/pr-7.18001" "$routes_dir/pr-7.18002"
play_well "$here" install --check --diff
expect "the dry run names a route that is wrong" grep -q "routes to correct:.* pr-7.18002" "$work/play"
sudo systemctl stop "$proxy_service" "$shared_service"
play_well "$here" install
expect "another install recovers a stopped preview and a wrong route" test "$(sudo ls "$routes_dir" | tr '\n' ' ')" = "pr-121.18002 pr-7.18001 "
still_works
for pr_number in 7 121; do
  sudo "$here/preview-host.sh" remove "$pr_number" >/dev/null
done

echo "== the key of the deploy account =="
expect_refusal "a deploy without a key" "Permission denied" \
  env SSH_USER="$deploy_user" SSH_IDENTITY_FILE="$work/key" "$here/run-on-host.sh" list
authorize() {
  cat >"$work/authorize.pub"
  play "$here" authorize -vvv -e "public_key_file=$work/authorize.pub"
}
expect_refusal "a private key" "that is a private key" authorize <"$work/key"
expect "and not printed" test -z "$(grep -F -f <(grep -v -e '-----' "$work/key") "$work/refusal" || true)"
expect_refusal "the key of an administrator" "already accepts this key" authorize <"$work/admin-key.pub"
expect_refusal "two keys" "one public key on one line" authorize < <(cat "$work/key.pub" "$work/key.pub")
expect_refusal "a key with options" "starts with ssh-ed25519" authorize < <(printf 'command="/bin/sh" %s\n' "$(cat "$work/key.pub")")
play_well "$here" authorize -e "public_key_file=$work/key.pub"
expect "the fingerprint is shown" grep -Fq "$(ssh-keygen -l -f "$work/key.pub" | cut -d ' ' -f 2)" "$work/play"
export SSH_USER=$deploy_user SSH_IDENTITY_FILE=$work/key
expect "the key can list the previews" test -z "$("$here/run-on-host.sh" list)"

echo "== what the deploy account cannot do =="
digest=$(library_digest "$root" "")
marker=$work/escaped
mkdir -m 0777 "$marker"
gateway_refuses() {
  expect_refusal "the command line '$1'" "this account only runs the preview commands" ask_gateway "$1"
}
expect_refusal "a login shell" "this account only runs the preview commands" ask_gateway
expect_refusal "a login shell with a terminal" "PTY allocation request failed" ask_gateway -tt
gateway_refuses "id"
gateway_refuses "sh -c id"
gateway_refuses "$digest"
gateway_refuses "$digest list; touch $marker/1"
gateway_refuses "$digest list && touch $marker/1"
gateway_refuses "$digest remove \$(touch $marker/1)"
gateway_refuses "$digest remove \`touch $marker/1\`"
gateway_refuses "$digest remove 7 | sh"
gateway_refuses "$digest list > $marker/1"
gateway_refuses "$digest list"$'\n'"touch $marker/1"
gateway_refuses "$digest remove /etc"
gateway_refuses "$digest remove *"
expect_refusal "a very long command line" "too long" ask_gateway "$digest $(head -c 600 /dev/zero | tr '\0' a)"
expect_refusal "another version of the scripts" "differ from the ones of this commit" ask_gateway "${digest//[0-9]/0} list"
expect_refusal "sftp" "" sftp -i "$work/key" -o "UserKnownHostsFile=$work/known_hosts" -o BatchMode=yes -b /dev/null "$deploy_user@127.0.0.1"
ssh -N -L 127.0.0.1:18999:127.0.0.1:8710 -i "$work/key" -o "UserKnownHostsFile=$work/known_hosts" \
  -o BatchMode=yes "$deploy_user@127.0.0.1" 2>/dev/null &
forwarding=$!
sleep 2
expect "a forwarded port leads nowhere" test -z "$(curl -s --max-time 5 http://127.0.0.1:18999/ || true)"
kill "$forwarding" 2>/dev/null || true
expect_refusal "a port forwarded from the host" "remote port forwarding failed" \
  ssh -N -R 127.0.0.1:18998:127.0.0.1:22 -o ExitOnForwardFailure=yes -i "$work/key" \
  -o "UserKnownHostsFile=$work/known_hosts" -o BatchMode=yes "$deploy_user@127.0.0.1"

host_program=$library_dir/preview-host.sh
zeros=$(printf '%064d' 0)
for refused in "remove ../7" "remove 07" "remove 7;id" "deploy 7 /bin/sh" "deploy 7 shared shared" \
  "deploy 7 $zeros 0 $zeros 1" "deploy 7 $zeros 09 $zeros 1" "deploy 7 $zeros 999999999999 $zeros 1" \
  "deploy 7 $zeros a[\$(touch\${IFS}$marker/2)] $zeros 1" "deploy 7 $zeros 1 $zeros 99999999" \
  "deploy-shared x 1 x 1" "store-site .." "issue-invite production" "seed ../shared" \
  "delete-account -x" "delete-account --help" "sh" "--help" "undo"; do
  read -r -a words <<<"$refused"
  expect_refusal "sudo with '$refused'" "" as_deploy_account sudo -n "$host_program" "${words[@]}"
done
expect_refusal "sudo without a command" "" as_deploy_account sudo -n "$host_program"
expect_refusal "sudo with another program" "" as_deploy_account sudo -n /usr/bin/id
expect_refusal "sudo with a playbook" "" as_deploy_account sudo -n /usr/bin/ansible-playbook "$here/host/install.yml"
expect "the installed scripts have no playbook" test -z "$(find -H "$library_dir" -name '*.yml')"
expect_refusal "sudo with a shell for the same script" "" as_deploy_account sudo -n /bin/bash "$host_program" list
expect_refusal "sudo as another user" "" as_deploy_account sudo -n -u "$preview_user" "$host_program" list
expect_refusal "sudo with a variable" "" as_deploy_account sudo -n "BASH_ENV=$marker/env" "$host_program" list
echo "touch $marker/3" >"$marker/env"
as_deploy_account env "BASH_ENV=$marker/env" sudo -n "$host_program" list >/dev/null
expect_refusal "systemctl" "" as_deploy_account systemctl --no-ask-password restart whorlytail-server.service
expect "none of these ran anything" test "$(find "$marker" -mindepth 1 -printf '%f ')" = "env "
for path in "$library_dir" "$deploy_home" "$proxy_dir" "$(dirname "$shared_env")" "$preview_root" /srv/whorlytail; do
  expect "it cannot write under $path" test -z "$(as_deploy_account find -H "$path" -writable ! -type l 2>/dev/null || true)"
done
expect "it is in no other group" test "$(id -nG "$deploy_user")" = "$deploy_user"
expect "nothing of a refused upload is left" test -z "$(sudo ls "$uploads_dir")"

echo "== the proxy =="
python3 "$here/check-proxy.py" /usr/bin/caddy
expect "it has no admin endpoint" test "$(sudo ss -Hlxtnp | grep -c '"caddy"')" = 1
expect "its user is neither root nor one of the previews'" bash -c \
  '[[ ! $1 =~ ^(root|'"$preview_user|$instance_user|$deploy_user"')$ ]]' _ "$(ps -o user:32= -p "$(unit_state MainPID "$proxy_service")")"
expect "it has its memory limit" test "$(unit_state MemoryMax "$proxy_service")" = "$((256 * 1024 * 1024))"

echo "== one pull request with the shared binary and one with its own =="
"$here/run-on-host.sh" deploy 7 shared
"$here/run-on-host.sh" deploy 8 "$work/artifact" "$root/deploy/preview/config.yaml"
expect "pull request 7 answers" answers /r/pr-7
expect "pull request 8 answers" answers /r/pr-8
expect "an instance stops without waiting for its timeout" timeout 5 sudo systemctl stop "$(instance_service 7)"
sudo systemctl start "$(instance_service 7)"
for pr_number in 7 8; do
  printf '%s\n' "$DEMO_PASSWORD" | "$here/run-on-host.sh" seed "$pr_number" >"$work/seed-$pr_number"
  expect "pull request $pr_number has the sample plans" grep -qx 'plans=3' "$work/seed-$pr_number"
done
printf '%s\n' "$DEMO_PASSWORD" | python3 "$here/check-live.py" "$public_port" "$site_origin" 7 8

echo "== what one instance can reach =="
instance_pid=$(systemctl show --property MainPID --value "$(instance_service 7)")
expect "it sees its own data" sudo test -e "/proc/$instance_pid/root$(instance_dir 7)/data/accounts.sqlite"
expect "it does not see another pull request" absent "/proc/$instance_pid/root$(instance_dir 8)"
expect "it does not see the shared preview" absent "/proc/$instance_pid/root$preview_root/data"
expect "its databases are on a filesystem of their own" test "$(findmnt --noheadings --output FSTYPE --mountpoint "$(instance_dir 7)/data")" = "ext4"
expect "that has the size of the limit" test "$(sudo stat -c %s "$(instance_data_image 7)")" = "$data_limit_bytes"
expect "and takes it from the disk at once" test "$(($(sudo stat -c %b "$(instance_data_image 7)") * 512))" -ge "$data_limit_bytes"
expect "its temporary files are in memory" test "$(sudo grep -Ec ' /(var/)?tmp .* - tmpfs ' "/proc/$instance_pid/mountinfo")" -ge 2
expect "its user is not the shared preview's" test "$(ps -o user:32= -p "$instance_pid")" = "$instance_user"
expect "it shares no memory with other processes" test "$(sudo readlink "/proc/$instance_pid/ns/ipc")" != "$(sudo readlink /proc/1/ns/ipc)"
expect "it has the memory limit" test "$(unit_state MemoryMax "$(instance_service 7)")" = "$((512 * 1024 * 1024))"
expect "all instances share one limit" test "$(unit_state Slice "$(instance_service 7)") $(unit_state MemoryMax "$instance_slice")" = "$instance_slice $((2 * 1024 * 1024 * 1024))"

mkdir "$work/probe"
cp "$here/check-live-probe.py" "$work/probe/whorlytail-server"
(cd "$work/probe" && sha256sum whorlytail-server >whorlytail-server.sha256)
other_address=$(hostname -I | cut -d ' ' -f 1)
python3 -m http.server --bind "$other_address" 18999 >/dev/null 2>&1 &
other_host=$!
sleep 1
echo "# probe=$other_address:18999 signal=$instance_pid" >"$work/probe.yaml"
"$here/run-on-host.sh" deploy 9 "$work/probe" "$work/probe.yaml"
curl -s --fail "http://127.0.0.1:$public_port/r/pr-9/" >"$work/reach-server"
sudo journalctl --sync
sudo journalctl --namespace "$journal_namespace" --sync
expect "the server's log is in the journal of the instances" test -n "$(sudo journalctl --namespace "$journal_namespace" --quiet --grep 'probe is listening')"
expect "and not in the host's" test -z "$(sudo journalctl --quiet --unit "$(instance_service 9)" --grep 'probe is listening' || true)"
"$here/run-on-host.sh" issue-invite 9 >"$work/reach-invite"
echo "== a hostile shared preview =="
"$here/run-on-host.sh" deploy-shared "$work/probe" "$work/probe.yaml"
curl -s --fail "http://127.0.0.1:$public_port/" >"$work/reach-shared"
"$here/run-on-host.sh" issue-invite shared >"$work/reach-shared-invite"
sudo install -d -o root -g root -m 0755 "$work/link-target"
sudo -u "$preview_user" mv "$shared_tenants_dir" "$shared_tenants_dir.away"
sudo -u "$preview_user" ln -s "$work/link-target" "$shared_tenants_dir"
"$here/run-on-host.sh" deploy-shared "$work/artifact" "$root/deploy/preview/config.yaml" || true
expect "a link that it left behind gives it nothing" test "$(stat -c '%U %a' "$work/link-target")" = "root 755"
sudo rm "$shared_tenants_dir"
sudo -u "$preview_user" mv "$shared_tenants_dir.away" "$shared_tenants_dir"
"$here/run-on-host.sh" deploy-shared "$work/artifact" "$root/deploy/preview/config.yaml"
"$here/run-on-host.sh" deploy-shared "$work/artifact" "$root/deploy/preview/config.yaml"
expect "the shared preview answers again" answers ""
expect "few replaced binaries are kept" test "$(sudo find "$(dirname "$shared_binary")" -name '*.prev-*' | wc -l)" -le 3
kill "$other_host"
for command in shared shared-invite; do
  expect "the $command sees no pull request" grep -qx "directories=" "$work/reach-$command"
done
for command in server invite; do
  expect "the $command sees no other pull request" grep -qx "directories=pr-9" "$work/reach-$command"
  expect "the $command does not see the shared preview" grep -qx "shared=no" "$work/reach-$command"
  expect "the $command cannot store more than its limit" grep -qx "full=yes" "$work/reach-$command"
done
for command in server invite shared shared-invite; do
  expect "the $command does not see production" grep -qx "production=no" "$work/reach-$command"
  expect "the $command cannot signal another server" grep -qx "signal=no" "$work/reach-$command"
  expect "the $command cannot connect to production or the shared preview" grep -qx "servers=" "$work/reach-$command"
  expect "the $command cannot send a datagram" grep -qx "datagram=no" "$work/reach-$command"
  expect "the $command cannot use Unix sockets" grep -qx "unix=no" "$work/reach-$command"
  # A container cannot attach the socket filters that these two settings need.
  if ! systemd-detect-virt --quiet --container; then
    expect "the $command cannot listen on the port of another server" grep -qx "listen=no" "$work/reach-$command"
    expect "the $command cannot reach another host" grep -qx "connect=no" "$work/reach-$command"
  fi
done
echo "# invite=hang" >"$work/hang.yaml"
"$here/run-on-host.sh" deploy 9 "$work/probe" "$work/hang.yaml"
expect_refusal "an invite that takes too long" "issued no invite" "$here/run-on-host.sh" issue-invite 9
"$here/run-on-host.sh" remove 9 >/dev/null

echo "== a host whose firewall unit does nothing =="
sudo mkdir -p "/run/systemd/system/$firewall_service.d"
printf '[Service]\nExecStart=\nExecStart=/bin/true\n' | sudo tee "/run/systemd/system/$firewall_service.d/check.conf" >/dev/null
sudo systemctl daemon-reload
sudo systemctl stop "$firewall_timer"
sudo nft delete table inet "$firewall_table"
expect_refusal "a deploy without the rules" "did not load the rules" "$here/run-on-host.sh" deploy 9 shared
sudo rm -r "/run/systemd/system/$firewall_service.d"
sudo systemctl daemon-reload
sudo systemctl start "$firewall_timer" "$firewall_service"

echo "== after a restart of the host, and after something deleted the firewall rules =="
sudo systemctl stop "$firewall_timer" "$(instance_service 7)" "$(instance_data_mount 7)"
sudo nft delete table inet "$firewall_table"
expect "the databases are not mounted" absent "$(instance_dir 7)/data/accounts.sqlite"
sudo systemctl start "$(instance_service 7)"
expect "an instance brings back its databases" sudo test -e "$(instance_dir 7)/data/accounts.sqlite"
expect "and the firewall" has_firewall
sudo nft delete table inet "$firewall_table"
"$here/run-on-host.sh" deploy 9 shared
expect "a deploy brings back the firewall" has_firewall
"$here/run-on-host.sh" remove 9 >/dev/null
sudo systemctl start "$firewall_timer"
sudo nft delete table inet "$firewall_table"
for _ in $(seq 1 60); do
  ! has_firewall 2>/dev/null || break
  sleep 1
done
expect "the timer brings back the firewall while instances run" has_firewall
sudo cp "$proxy_dir/firewall.nft" "$work/firewall.nft"
echo broken | sudo tee "$proxy_dir/firewall.nft" >/dev/null
expect_refusal "an instance without its firewall" "dependency" sudo systemctl restart "$(instance_service 7)"
sudo cp "$work/firewall.nft" "$proxy_dir/firewall.nft"
sudo systemctl start "$(instance_service 7)"

echo "== stored clients =="
mkdir "$work/client"
echo client >"$work/client/index.html"
tar -C "$work/client" -czf - . | "$here/run-on-host.sh" store-site 7
expect_refusal "a broken archive" "not a complete tar.gz" "$here/run-on-host.sh" store-site 7 <<<broken
expect_refusal "a client over the limit" "is over $upload_limit_bytes bytes" \
  "$here/run-on-host.sh" store-site 7 < <(head -c "$((upload_limit_bytes + 1))" /dev/zero)
"$here/run-on-host.sh" collect-sites >"$work/sites.tar"
expect "the stored client is collected" test "$(tar -tf "$work/sites.tar")" = "pr-7.tar.gz"
expect "the stored client is listed" grep -q ' pr-7.tar.gz$' <("$here/run-on-host.sh" list-sites)

echo "== a second push starts with new databases =="
slot_before=$(instance_port 7)
"$here/run-on-host.sh" deploy 7 shared
expect "and the same port" test "$(instance_port 7)" = "$slot_before"
echo | "$here/run-on-host.sh" seed 7 >"$work/seed-again"
expect "the demo account is seeded again" grep -qx 'plans=3' "$work/seed-again"
expect "its generated password is for root only" test "$(sudo stat -c '%U %a' "$(instance_password 7)")" = "root 600"
expect "a redeploy keeps the stored client" sudo test -e "$(instance_site 7)"

echo "== refusals =="
python3 -m http.server --bind 127.0.0.1 18003 >/dev/null 2>&1 &
squatter=$!
sleep 1
"$here/run-on-host.sh" deploy 1007 shared
expect "a pull request skips a port that something else uses" test "$(instance_port 1007)" = 18004
kill "$squatter"
"$here/run-on-host.sh" remove 1007 >/dev/null
printf '#!/bin/sh\nexit 1\n' >"$work/broken-server"
mkdir "$work/broken"
cp "$work/broken-server" "$work/broken/whorlytail-server"
(cd "$work/broken" && sha256sum whorlytail-server >whorlytail-server.sha256)
expect_refusal "a binary that does not start" "did not answer" \
  "$here/run-on-host.sh" deploy 10 "$work/broken" "$root/deploy/preview/config.yaml"
expect "nothing of it is left" absent "$(instance_dir 10)"
expect "nor its settings" absent "$(instance_env 10)"
expect "the other pull requests still answer" answers /r/pr-8
sudo mv "$shared_env" "$shared_env.away"
expect_refusal "a deploy that fails halfway" "has no preview API now" "$here/run-on-host.sh" deploy 10 shared
sudo mv "$shared_env.away" "$shared_env"
expect "nothing of that one is left" absent "$(instance_env 10)"
"$here/run-on-host.sh" remove 8 >/dev/null
expect "the route of a removed pull request is gone" is_missing /r/pr-8
sudo touch "$routes_dir/pr-900.18002" "$routes_dir/pr-900.8712"
expect "a stale route and a malformed one lead nowhere" is_missing /r/pr-900
sudo install -d -m 0750 "$(instance_dir 901)"
sudo install -m 0600 /dev/null "$(instance_env 901)"
sudo install -d "$(dirname "$(instance_drop_in 901)")"
render_drop_in 18002 | sudo tee "$(instance_drop_in 901)" >/dev/null
"$here/run-on-host.sh" deploy 8 shared
expect "a cut off deploy keeps its port" test "$(instance_port 8)" = 18003
expect "removing it works" test "$("$here/run-on-host.sh" remove 901)" = "removed=true"
"$here/run-on-host.sh" deploy 902 shared
expect "its port is free again" test "$(instance_port 902)" = 18002
expect "a route that was left behind does not lead to it" is_missing /r/pr-900
"$here/run-on-host.sh" remove 902 >/dev/null
(sleep 8 | "$here/run-on-host.sh" store-site 8) >/dev/null 2>&1 &
slow_upload=$!
sleep 2
expect "a slow upload does not hold up the others" timeout 5 "$here/run-on-host.sh" list
wait "$slow_upload" || true
for pr_number in 11 12 13 14 15 16; do
  "$here/run-on-host.sh" deploy "$pr_number" shared
done
expect_refusal "a ninth pull request" "already have an instance" "$here/run-on-host.sh" deploy 17 shared
expect "a pull request that has a slot can deploy again" "$here/run-on-host.sh" deploy 16 shared

echo "== teardown =="
expect "removing pull request 7 reports it" test "$("$here/run-on-host.sh" remove 7)" = "removed=true"
expect "its route is gone" is_missing /r/pr-7
for path in "$(instance_dir 7)" "$(instance_env 7)" "$(instance_password 7)" "$(instance_site 7)" "$unit_dir/$(instance_data_mount 7)" "$(dirname "$(instance_drop_in 7)")"; do
  expect "$path is gone" absent "$path"
done
expect "it has no route file" test -z "$(find "$routes_dir" -name 'pr-7.*')"
expect "its databases are not mounted" test -z "$(findmnt --noheadings --list --output TARGET | grep "^$(instance_dir 7)/" || true)"
expect "its unit is stopped" test "$(systemctl is-active "$(instance_service 7)" || true)" = "inactive"
expect "its unit is disabled" test "$(systemctl is-enabled "$(instance_service 7)" || true)" = "disabled"
expect "removing it again works" test "$("$here/run-on-host.sh" remove 7)" = "removed=false"
expect "pull request 8 still answers" answers /r/pr-8
expect "the shared preview still answers" answers ""

echo "== undo =="
expect "the firewall is loaded" has_firewall
play_well "$here" undo
is_undone
expect_refusal "a deploy after it" "Permission denied" "$here/run-on-host.sh" list
play_well "$here" undo
expect "a second undo changes nothing" answers ""

play_well "$here" install
expect "the host can be prepared again" answers ""

wait_for_guards
expect "no playbook left a unit behind" test -z "$(systemctl list-units --all --no-legend 'whorlytail-preview-guard-*' 'whorlytail-preview-playbook-*')"
expect "nothing of production changed" diff "$work/production" <(production_state)
expect "no staging directory is left" test -z "$(find /tmp -maxdepth 1 -name 'whorlytail-preview-*' 2>/dev/null)"
echo "pull request previews ok"
