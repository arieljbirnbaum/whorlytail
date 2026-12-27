#!/usr/bin/env bash
# Run the pull request preview scripts against this machine as if it were the preview host.
#   deploy/preview/pr/check-live.sh SERVER_BINARY
# For a disposable machine only, such as a CI runner: it installs packages, users and units.
# Needs systemd and passwordless sudo. Talks to itself over SSH the way a workflow does.
set -euo pipefail

if [ "$#" -ne 1 ] || [ ! -x "$1" ]; then
  echo "usage: check-live.sh SERVER_BINARY" >&2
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

status_of() {
  curl -s -o /dev/null -w '%{http_code}' --max-time 10 -X OPTIONS "http://127.0.0.1:$public_port$1/rpc" || true
}

answers() {
  [ "$(status_of "$1")" = "200" ] || [ "$(status_of "$1")" = "204" ]
}

is_missing() {
  has_status "$1" 404
}

has_status() {
  [ "$(status_of "$1")" = "$2" ]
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

# Lists the request bodies that the proxy keeps in files. Those would be in the host's memory.
stored_bodies() {
  local pid
  for pid in $(pgrep -f 'nginx: worker process'); do
    sudo find "/proc/$pid/fd" -lname '*/client-body/*'
  done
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

echo "== a preview host with only the shared preview server =="
command -v sshd >/dev/null || [ -x /usr/sbin/sshd ] || sudo DEBIAN_FRONTEND=noninteractive apt-get install -y openssh-server
sudo systemctl start ssh
mkdir -p "$HOME/.ssh"
chmod 700 "$HOME/.ssh"
ssh-keygen -q -t ed25519 -N '' -f "$work/key"
cat "$work/key.pub" >>"$HOME/.ssh/authorized_keys"
chmod 600 "$HOME/.ssh/authorized_keys"
ssh-keyscan -T 10 127.0.0.1 >"$work/known_hosts" 2>/dev/null
export SSH_HOST=127.0.0.1 SSH_PORT=22 SSH_USER
SSH_USER=$(id -un)
export SSH_IDENTITY_FILE=$work/key SSH_KNOWN_HOSTS_FILE=$work/known_hosts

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
  ENV_DIR="$(dirname "$shared_env")" ENV_FILE="$shared_env" SYSTEMD_UNIT="/etc/systemd/system/$shared_service" \
  SERVICE_REQUIRES=local-fs.target SERVICE_AFTER=local-fs.target \
  SERVICE_REQUIRES_MOUNTS="$preview_root/app $preview_root/data" SERVICE_READ_WRITE_PATHS="$preview_root/data" \
  WHORLYTAIL_PORT="$public_port" WHORLYTAIL_ACCOUNTS_DB="$preview_root/data/accounts.sqlite" \
  WHORLYTAIL_TENANTS_DIR="$preview_root/data/tenants" WHORLYTAIL_SERVER_NAME="$server_name" \
  WHORLYTAIL_ALLOWED_ORIGIN="$site_origin" WHORLYTAIL_CONFIG="$shared_config" \
  WHORLYTAIL_CONFIG_SOURCE="$root/deploy/preview/config.yaml" \
  "$root/deploy/server/deploy.sh" "$work/artifact/whorlytail-server" \
  "$(cut -d ' ' -f 1 "$work/artifact/whorlytail-server.sha256")"
expect "the shared preview answers before the bootstrap" answers ""

echo "== a host that was never bootstrapped =="
expect_refusal "a deploy" "bootstrap-host.sh" "$here/run-on-host.sh" deploy 7 shared
expect "removing nothing works" test "$("$here/run-on-host.sh" remove 7)" = "removed=false"
"$here/run-on-host.sh" collect-sites >"$work/none.tar"
expect "no client is stored" test -z "$(tar -tf "$work/none.tar")"

echo "== the bootstrap: a dry run, a failure, an interruption, and twice for real =="
expect "the dry run finds the host ready" test "$(sudo "$here/bootstrap-host.sh" check | tail -n 1)" = "this host is ready for install"
expect "the dry run changed nothing" absent "$proxy_dir"
# shellcheck disable=SC2016 # systemd expands it
before_shared_start 'test ${WHORLYTAIL_PORT} != '"$shared_port"
expect_refusal "a shared preview that does not start on its new port" "back on port $public_port" \
  sudo "$here/bootstrap-host.sh" install
expect "the shared preview answers after the failure" answers ""
# shellcheck disable=SC2016
before_shared_start 'test ${WHORLYTAIL_PORT} = '"$public_port"' || sleep 20'
(sudo "$here/bootstrap-host.sh" install 2>&1 | cat >"$work/interrupted"; exit "${PIPESTATUS[0]}") &
interrupted=$!
for _ in $(seq 1 100); do
  [ "$(unit_state SubState "$shared_service")" != "start-pre" ] || break
  sleep 0.1
done
expect "the cutover is under way" test "$(unit_state SubState "$shared_service")" = "start-pre"
sudo pkill -TERM -f "^bash $here/bootstrap-host.sh install"
if wait "$interrupted"; then
  echo "check-live.sh: an interrupted bootstrap reported success" >&2
  exit 1
fi
expect "the shared preview answers after the interruption" answers ""
start_shared_as_before
sudo "$here/bootstrap-host.sh" install
expect "the shared preview answers behind the proxy" answers ""
sudo systemctl stop "$proxy_service" "$shared_service"
sudo "$here/bootstrap-host.sh" install
expect "a second bootstrap recovers a stopped preview" answers ""
sudo "$here/bootstrap-host.sh" install
expect "the shared preview answers after a second bootstrap" answers ""
expect "nothing listens on port 80 for nginx" test -z "$(sudo ss -Hltnp 'sport = :80' | grep nginx || true)"

echo "== one pull request with the shared binary and one with its own =="
"$here/run-on-host.sh" deploy 7 shared
"$here/run-on-host.sh" deploy 8 "$work/artifact" "$root/deploy/preview/config.yaml"
expect "pull request 7 answers" answers /r/pr-7
expect "pull request 8 answers" answers /r/pr-8
expect "an instance stops without waiting for its timeout" timeout 5 sudo systemctl stop "$(instance_service 7)"
sudo systemctl start "$(instance_service 7)"
DEMO_PASSWORD=$(python3 -c 'import secrets; print(secrets.token_urlsafe(24))')
export DEMO_PASSWORD
for pr_number in 7 8; do
  "$here/seed-instance.sh" "$pr_number" "$server_name" demo Europe/Berlin >"$work/seed-$pr_number"
  expect "pull request $pr_number has the sample plans" grep -qx 'plans=3' "$work/seed-$pr_number"
done
printf '%s\n' "$DEMO_PASSWORD" | python3 "$here/check-live.py" "$public_port" "$site_origin" 7 8
unset DEMO_PASSWORD
exec 8<>"/dev/tcp/127.0.0.1/$public_port"
printf 'POST /rpc HTTP/1.1\r\nHost: preview-api.test\r\nContent-Length: 900000\r\n\r\n' >&8
head -c 500000 /dev/zero >&8
sleep 1
expect "the proxy does not store an unfinished upload" test -z "$(stored_bodies)"
exec 8>&-

echo "== a bootstrap that brings a broken proxy =="
cp -R "$root/deploy" "$work/broken-deploy"
sed -i 's,^ExecStart=.*,ExecStart=/bin/false,' "$work/broken-deploy/preview/pr/$proxy_service"
expect_refusal "a proxy that does not start" "previous proxy config and units are running again" \
  sudo "$work/broken-deploy/preview/pr/bootstrap-host.sh" install
expect "pull request 7 answers through the previous proxy" answers /r/pr-7
expect "the shared preview answers through it" answers ""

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
python3 -m http.server --bind 127.0.0.1 8710 >/dev/null 2>&1 &
production=$!
python3 -m http.server --bind ::1 8710 >/dev/null 2>&1 &
production_v6=$!
sleep 1
for address in 127.0.0.1 ::1; do
  expect "a stand-in for production answers on $address" accepts_connection "$address" 8710
done
echo "# probe=$other_address:18999 signal=$instance_pid" >"$work/probe.yaml"
"$here/run-on-host.sh" deploy 9 "$work/probe" "$work/probe.yaml"
# The old nginx worker may still answer right after the reload.
curl -s --fail --retry 5 --retry-delay 1 --retry-all-errors "http://127.0.0.1:$public_port/r/pr-9/" >"$work/reach-server"
sudo journalctl --sync
sudo journalctl --namespace "$journal_namespace" --sync
expect "the server's log is in the journal of the instances" test -n "$(sudo journalctl --namespace "$journal_namespace" --quiet --grep 'probe is listening')"
expect "and not in the host's" test -z "$(sudo journalctl --quiet --unit "$(instance_service 9)" --grep 'probe is listening' || true)"
"$here/run-on-host.sh" issue-invite 9 >"$work/reach-invite"
kill "$other_host" "$production" "$production_v6"
for command in server invite; do
  expect "the $command sees no other pull request" grep -qx "directories=pr-9" "$work/reach-$command"
  expect "the $command does not see the shared preview" grep -qx "shared=no" "$work/reach-$command"
  expect "the $command cannot signal another server" grep -qx "signal=no" "$work/reach-$command"
  expect "the $command cannot connect to production or the shared preview" grep -qx "servers=" "$work/reach-$command"
  expect "the $command cannot send a datagram" grep -qx "datagram=no" "$work/reach-$command"
  expect "the $command cannot store more than its limit" grep -qx "full=yes" "$work/reach-$command"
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
"$here/run-on-host.sh" deploy 7 shared
"$here/seed-instance.sh" 7 "$server_name" demo Europe/Berlin >"$work/seed-again"
expect "the demo account is seeded again" grep -qx 'plans=3' "$work/seed-again"
expect "its generated password is for root only" test "$(sudo stat -c '%U %a' "$(instance_password 7)")" = "root 600"
expect "a redeploy keeps the stored client" sudo test -e "$(instance_site 7)"

echo "== refusals =="
expect_refusal "a pull request with the same port" "belongs to pull request 7" "$here/run-on-host.sh" deploy 1007 shared
python3 -m http.server --bind 127.0.0.1 "$(instance_port 9)" >/dev/null 2>&1 &
squatter=$!
sleep 1
expect_refusal "a port that something else uses" "in use by something other" "$here/run-on-host.sh" deploy 9 shared
kill "$squatter"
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
sudo install -d -m 0755 "$routes_dir/pr-0.conf"
expect_refusal "a removal while the proxy refuses its config" "$proxy_service" "$here/run-on-host.sh" remove 8
expect "the instance is kept for another attempt" sudo test -e "$(instance_dir 8)/data/accounts.sqlite"
sudo rmdir "$routes_dir/pr-0.conf"
expect "the next attempt removes it" test "$("$here/run-on-host.sh" remove 8)" = "removed=true"
expect "and its route" is_missing /r/pr-8
"$here/run-on-host.sh" deploy 8 shared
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
for path in "$(instance_dir 7)" "$(instance_env 7)" "$(instance_password 7)" "$(instance_site 7)" "$(instance_route 7)" "$unit_dir/$(instance_data_mount 7)" "$(dirname "$(instance_drop_in 7)")"; do
  expect "$path is gone" absent "$path"
done
expect "its databases are not mounted" test -z "$(findmnt --noheadings --list --output TARGET | grep "^$(instance_dir 7)/" || true)"
expect "its unit is stopped" test "$(systemctl is-active "$(instance_service 7)" || true)" = "inactive"
expect "its unit is disabled" test "$(systemctl is-enabled "$(instance_service 7)" || true)" = "disabled"
expect "removing it again works" test "$("$here/run-on-host.sh" remove 7)" = "removed=false"
expect "pull request 8 still answers" answers /r/pr-8
expect "the shared preview still answers" answers ""

echo "== undo =="
expect "the firewall is loaded" has_firewall
sudo "$here/bootstrap-host.sh" undo
# undo also removed the nft command, unless the host had it before.
command -v nft >/dev/null || sudo DEBIAN_FRONTEND=noninteractive apt-get install -y nftables >/dev/null
expect "the firewall is gone" test -z "$(sudo nft list tables | grep "$firewall_table" || true)"
expect "the shared preview answers without the proxy" answers ""
expect "it has its first settings" sudo grep -qx "WHORLYTAIL_PORT=$public_port" "$shared_env"
expect "no pull request is left" test -z "$("$here/run-on-host.sh" list)"
for path in "$proxy_dir" "$instances_dir" "$instance_env_dir" "$sites_dir" "${host_files[@]}"; do
  expect "$path is gone" absent "$path"
done
expect "no instance is running" test -z "$(systemctl list-units --all --no-legend 'whorlytail-preview-pr@*')"
expect "the instances' user is gone" test -z "$(getent passwd "$instance_user" || true)"
expect "no data filesystem is attached" test -z "$(sudo losetup --list --noheadings --output BACK-FILE | grep "^$instances_dir/" || true)"
expect "the instances' journal is gone" test -z "$(sudo find /var/log/journal /run/log/journal -name "*.$journal_namespace" 2>/dev/null)"
expect "nginx.service is not masked" test "$(systemctl is-enabled nginx.service 2>/dev/null || true)" != "masked"
sudo "$here/bootstrap-host.sh" undo
expect "a second undo changes nothing" answers ""
sudo "$here/bootstrap-host.sh" install
expect "the host can be prepared again" answers ""
expect "no staging directory is left" test -z "$(find /tmp -maxdepth 1 -name 'whorlytail-preview-*' 2>/dev/null)"
echo "pull request previews ok"
