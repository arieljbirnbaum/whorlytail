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
trap 'rm -rf "$work"' EXIT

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

echo "== the bootstrap, twice =="
sudo "$here/bootstrap-host.sh"
expect "the shared preview answers behind the proxy" answers ""
sudo "$here/bootstrap-host.sh"
expect "the shared preview answers after a second bootstrap" answers ""
expect "nothing listens on port 80 for nginx" test -z "$(sudo ss -Hltnp 'sport = :80' | grep nginx || true)"

echo "== one pull request with the shared binary and one with its own =="
"$here/run-on-host.sh" deploy 7 shared
"$here/run-on-host.sh" deploy 8 "$work/artifact" "$root/deploy/preview/config.yaml"
expect "pull request 7 answers" answers /r/pr-7
expect "pull request 8 answers" answers /r/pr-8
DEMO_PASSWORD=$(python3 -c 'import secrets; print(secrets.token_urlsafe(24))')
export DEMO_PASSWORD
for pr_number in 7 8; do
  "$here/seed-instance.sh" "$pr_number" "$server_name" demo Europe/Berlin >"$work/seed-$pr_number"
  expect "pull request $pr_number has the sample plans" grep -qx 'plans=3' "$work/seed-$pr_number"
done
printf '%s\n' "$DEMO_PASSWORD" | python3 "$here/check-live.py" "$public_port" "$site_origin" 7 8
unset DEMO_PASSWORD

echo "== what one instance can reach =="
instance_pid=$(systemctl show --property MainPID --value "$(instance_service 7)")
expect "it sees its own data" sudo test -e "/proc/$instance_pid/root$(instance_dir 7)/data/accounts.sqlite"
expect "it does not see another pull request" absent "/proc/$instance_pid/root$(instance_dir 8)"
expect "it does not see the shared preview" absent "/proc/$instance_pid/root$preview_root/data"
expect "it has the memory limit" test "$(systemctl show --property MemoryMax --value "$(instance_service 7)")" = "$((512 * 1024 * 1024))"

echo "== stored clients =="
mkdir "$work/client"
echo client >"$work/client/index.html"
tar -C "$work/client" -czf - . | "$here/run-on-host.sh" store-site 7
expect_refusal "a broken archive" "not a complete tar.gz" "$here/run-on-host.sh" store-site 7 <<<broken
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
expect "the other pull requests still answer" answers /r/pr-8
for pr_number in 11 12 13 14 15 16; do
  "$here/run-on-host.sh" deploy "$pr_number" shared
done
expect_refusal "a ninth pull request" "already have an instance" "$here/run-on-host.sh" deploy 17 shared
expect "a pull request that has a slot can deploy again" "$here/run-on-host.sh" deploy 16 shared

echo "== teardown =="
expect "removing pull request 7 reports it" test "$("$here/run-on-host.sh" remove 7)" = "removed=true"
expect "its route is gone" is_missing /r/pr-7
for path in "$(instance_dir 7)" "$(instance_env 7)" "$(instance_password 7)" "$(instance_site 7)" "$(instance_route 7)"; do
  expect "$path is gone" absent "$path"
done
expect "its unit is stopped" test "$(systemctl is-active "$(instance_service 7)" || true)" = "inactive"
expect "its unit is disabled" test "$(systemctl is-enabled "$(instance_service 7)" || true)" = "disabled"
expect "removing it again works" test "$("$here/run-on-host.sh" remove 7)" = "removed=false"
expect "pull request 8 still answers" answers /r/pr-8
expect "the shared preview still answers" answers ""
for pr_number in $("$here/run-on-host.sh" list); do
  "$here/run-on-host.sh" remove "$pr_number" >/dev/null
done
expect "no pull request is left" test -z "$("$here/run-on-host.sh" list)"
expect "no staging directory is left" test -z "$(find /tmp -maxdepth 1 -name 'whorlytail-preview-*' 2>/dev/null)"
echo "pull request previews ok"
