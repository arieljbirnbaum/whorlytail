#!/usr/bin/env bash
# Run the pull request preview scripts against this machine as if it were the preview host.
#   deploy/preview/pr/check-live.sh SERVER_BINARY PREVIOUS_CHECKOUT
# PREVIOUS_CHECKOUT is commit c00d84152f7cf09bc57f989bf236394eeebed429, whose proxy is nginx.
# For a disposable machine only, such as a CI runner: it installs packages, users and units.
# Needs systemd and passwordless sudo. Talks to itself over SSH the way a workflow does.
set -euo pipefail

if [ "$#" -ne 2 ] || [ ! -x "$1" ] || [ ! -f "$2/deploy/preview/pr/nginx.conf" ]; then
  echo "usage: check-live.sh SERVER_BINARY PREVIOUS_CHECKOUT" >&2
  exit 2
fi
if [ -z "${CI-}" ]; then
  echo "check-live.sh: this changes the machine it runs on; set CI=true on a disposable one" >&2
  exit 2
fi

here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/../../.." && pwd)
previous=$(cd "$2/deploy/preview/pr" && pwd)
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

interrupt_install() {
  local signal=$1
  local installing
  # shellcheck disable=SC2016 # systemd expands it
  before_shared_start "$2"
  (sudo "$here/bootstrap-host.sh" install 2>&1 | cat >"$work/interrupted"; exit "${PIPESTATUS[0]}") &
  installing=$!
  for _ in $(seq 1 300); do
    [ "$(unit_state SubState "$shared_service")" != "start-pre" ] || break
    sleep 0.1
  done
  expect "the install is under way" test "$(unit_state SubState "$shared_service")" = "start-pre"
  expect "and has changed the host" sudo test -e "$library_dir"
  sudo pkill "-$signal" -f "^bash $here/bootstrap-host.sh install"
  if wait "$installing"; then
    echo "check-live.sh: an interrupted install reported success" >&2
    exit 1
  fi
}

demo_can_log_in() {
  printf '%s\n' "$DEMO_PASSWORD" |
    python3 "$here/../verify-cookie-localhost.py" "http://127.0.0.1:$1" "$site_origin" demo >/dev/null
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
echo production | sudo tee /srv/whorlytail/app/index.html /srv/whorlytail/data/accounts.sqlite /etc/whorlytail/server.env >/dev/null
sudo tee /etc/systemd/system/whorlytail-server.service >/dev/null <<'UNIT'
[Service]
DynamicUser=yes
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

echo "== the previous version of the host, with instances on ports of their numbers =="
sudo "$previous/bootstrap-host.sh" install
DEMO_PASSWORD=$(python3 -c 'import secrets; print(secrets.token_urlsafe(24))')
export DEMO_PASSWORD
for pr_number in 7 121 1052; do
  "$previous/run-on-host.sh" deploy "$pr_number" shared
done
"$previous/seed-instance.sh" 121 "$server_name" demo Europe/Berlin >/dev/null
sudo systemctl stop "$(instance_service 1052)"
expect "pull request 121 has a port outside the pool" test "$(sudo sed -n 's/^WHORLYTAIL_PORT=//p' "$(instance_env 121)")" = 18121

echo "== the move to this version: a dry run, a failure, an interruption, a kill, and twice for real =="
expect "the dry run finds the host ready" test "$(sudo "$here/bootstrap-host.sh" check | tail -n 1)" = "this host is ready for install"
expect "the dry run changed nothing" absent "$library_dir"
cp -R "$root/deploy" "$work/broken-deploy"
sed -i 's,^ExecStart=.*,ExecStart=/bin/false,' "$work/broken-deploy/preview/pr/$proxy_service"
expect_refusal "a proxy that does not start" "previous proxy config and units are running again" \
  sudo "$work/broken-deploy/preview/pr/bootstrap-host.sh" install
previous_still_works() {
  expect "the shared preview answers through nginx" answers ""
  expect "pull request 7 does too" answers /r/pr-7
  expect "pull request 121 does too" answers /r/pr-121
  expect "on its old port" test "$(sudo sed -n 's/^WHORLYTAIL_PORT=//p' "$(instance_env 121)")" = 18121
  expect "from nginx" test "$(unit_state ExecStart "$proxy_service" | grep -c nginx)" = 1
  expect "and the new scripts are gone" absent "$library_dir"
  expect "a deploy with the previous scripts works" "$previous/run-on-host.sh" deploy 7 shared
}
previous_still_works
# shellcheck disable=SC2016 # systemd expands it
interrupt_install TERM 'test -e /etc/systemd/system/whorlytail-preview.service.d/confine.conf && sleep 20 || true'
start_shared_as_before
previous_still_works
# shellcheck disable=SC2016
interrupt_install KILL 'test -e /etc/systemd/system/whorlytail-preview.service.d/confine.conf && sleep 20 || true'
start_shared_as_before
sudo "$here/bootstrap-host.sh" install
moved_works() {
  expect "the shared preview answers through Caddy" answers ""
  expect "pull request 7 keeps its port" test "$(sudo sed -n 's/^WHORLYTAIL_PORT=//p' "$(instance_env 7)")" = 18007
  expect "pull request 121 has a port of the pool" test "$(sudo sed -n 's/^WHORLYTAIL_PORT=//p' "$(instance_env 121)")" = 18002
  expect "pull request 7 answers" answers /r/pr-7
  expect "pull request 121 answers" answers /r/pr-121
  expect "with its old accounts" demo_can_log_in 18002
  expect "the instance that was stopped stays stopped" is_missing /r/pr-1052
}
moved_works
for path in "$proxy_dir/nginx.conf" "$proxy_dir/pull-request-route.conf" /usr/sbin/nginx; do
  expect "$path is gone" absent "$path"
done
expect "nginx.service is not masked" test "$(systemctl is-enabled nginx.service 2>/dev/null || true)" != "masked"
expect "nothing listens on ports 80 and 2019 for caddy" test -z "$(sudo ss -Hltn 'sport = :80 or sport = :2019')"
sudo "$here/bootstrap-host.sh" install
moved_works
sudo systemctl stop "$proxy_service" "$shared_service"
sudo "$here/bootstrap-host.sh" install
expect "another install recovers a stopped preview" answers ""
expect_refusal "a proxy that does not start" "previous proxy config and units are running again" \
  sudo "$work/broken-deploy/preview/pr/bootstrap-host.sh" install
moved_works
expect_refusal "a deploy with the previous scripts" "is missing or out of date" "$previous/run-on-host.sh" deploy 7 shared
for pr_number in 7 121 1052; do
  sudo "$here/preview-host.sh" remove "$pr_number" >/dev/null
done

echo "== the key of the deploy account =="
expect_refusal "a deploy without a key" "Permission denied" \
  env SSH_USER="$deploy_user" SSH_IDENTITY_FILE="$work/key" "$here/run-on-host.sh" list
authorize() {
  sudo "$here/bootstrap-host.sh" authorize
}
expect_refusal "a private key" "that is a private key" authorize <"$work/key"
expect_refusal "the key of an administrator" "already accepts this key" authorize <"$work/admin-key.pub"
expect_refusal "two keys" "one public key on one line" authorize < <(cat "$work/key.pub" "$work/key.pub")
expect_refusal "a key with options" "starts with ssh-ed25519" authorize < <(printf 'command="/bin/sh" %s\n' "$(cat "$work/key.pub")")
authorize <"$work/key.pub"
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
expect_refusal "sudo with a shell for the same script" "" as_deploy_account sudo -n /bin/bash "$host_program" list
expect_refusal "sudo as another user" "" as_deploy_account sudo -n -u "$preview_user" "$host_program" list
expect_refusal "sudo with a variable" "" as_deploy_account sudo -n "BASH_ENV=$marker/env" "$host_program" list
echo "touch $marker/3" >"$marker/env"
as_deploy_account env "BASH_ENV=$marker/env" sudo -n "$host_program" list >/dev/null
expect_refusal "systemctl" "" as_deploy_account systemctl --no-ask-password restart whorlytail-server.service
expect "none of these ran anything" test "$(find "$marker" -mindepth 1 -printf '%f ')" = "env "
for path in "$library_dir" "$deploy_home" "$proxy_dir" "$(dirname "$shared_env")" "$preview_root" /srv/whorlytail; do
  expect "it cannot write under $path" test -z "$(as_deploy_account find "$path" -writable ! -type l 2>/dev/null || true)"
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
slot_before=$(sudo sed -n 's/^WHORLYTAIL_PORT=//p' "$(instance_env 7)")
"$here/run-on-host.sh" deploy 7 shared
expect "and the same port" test "$(sudo sed -n 's/^WHORLYTAIL_PORT=//p' "$(instance_env 7)")" = "$slot_before"
echo | "$here/run-on-host.sh" seed 7 >"$work/seed-again"
expect "the demo account is seeded again" grep -qx 'plans=3' "$work/seed-again"
expect "its generated password is for root only" test "$(sudo stat -c '%U %a' "$(instance_password 7)")" = "root 600"
expect "a redeploy keeps the stored client" sudo test -e "$(instance_site 7)"

echo "== refusals =="
python3 -m http.server --bind 127.0.0.1 18003 >/dev/null 2>&1 &
squatter=$!
sleep 1
"$here/run-on-host.sh" deploy 1007 shared
expect "a pull request skips a port that something else uses" test "$(sudo sed -n 's/^WHORLYTAIL_PORT=//p' "$(instance_env 1007)")" = 18004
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
echo WHORLYTAIL_PORT=18002 | sudo tee "$(instance_env 901)" >/dev/null
"$here/run-on-host.sh" deploy 8 shared
expect "a cut off deploy keeps its port" test "$(sudo sed -n 's/^WHORLYTAIL_PORT=//p' "$(instance_env 8)")" = 18003
expect "removing it works" test "$("$here/run-on-host.sh" remove 901)" = "removed=true"
"$here/run-on-host.sh" deploy 902 shared
expect "its port is free again" test "$(sudo sed -n 's/^WHORLYTAIL_PORT=//p' "$(instance_env 902)")" = 18002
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
sudo "$here/bootstrap-host.sh" undo
is_undone() {
  # undo also removed the nft command, unless the host had it before.
  command -v nft >/dev/null || sudo DEBIAN_FRONTEND=noninteractive apt-get install -y nftables >/dev/null
  expect "the firewall is gone" test -z "$(sudo nft list tables | grep "$firewall_table" || true)"
  expect "the shared preview answers without the proxy" answers ""
  expect "it has its first settings" sudo grep -qx "WHORLYTAIL_PORT=$public_port" "$shared_env"
  for path in "$proxy_dir" "$instances_dir" "$instance_env_dir" "$sites_dir" "$uploads_dir" "$library_dir" \
    "$deploy_home" "$unit_dir/$shared_service.d" "${host_files[@]}"; do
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
is_undone
expect_refusal "a deploy after it" "Permission denied" "$here/run-on-host.sh" list
sudo "$here/bootstrap-host.sh" undo
expect "a second undo changes nothing" answers ""

echo "== a host that never had the proxy: a failure, an interruption, and for real =="
# shellcheck disable=SC2016 # systemd expands it
before_shared_start 'test ${WHORLYTAIL_PORT} != '"$shared_port"
expect_refusal "a shared preview that does not start on its new port" "back on port $public_port" \
  sudo "$here/bootstrap-host.sh" install
expect "the shared preview answers after the failure" answers ""
# shellcheck disable=SC2016
interrupt_install TERM 'test ${WHORLYTAIL_PORT} = '"$public_port"' || sleep 20'
expect "the shared preview answers after the interruption" answers ""
start_shared_as_before
sudo "$here/bootstrap-host.sh" install
expect "the host can be prepared again" answers ""
sudo "$here/bootstrap-host.sh" undo
is_undone

echo "== back to the previous version =="
sudo "$previous/bootstrap-host.sh" install
export SSH_USER SSH_IDENTITY_FILE=$work/admin-key
SSH_USER=$(id -un)
"$previous/run-on-host.sh" deploy 7 shared
expect "a pull request answers through nginx again" answers /r/pr-7

expect "nothing of production changed" diff "$work/production" <(production_state)
expect "no staging directory is left" test -z "$(find /tmp -maxdepth 1 -name 'whorlytail-preview-*' 2>/dev/null)"
echo "pull request previews ok"
