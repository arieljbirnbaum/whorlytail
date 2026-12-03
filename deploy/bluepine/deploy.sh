#!/usr/bin/env bash
# Install a whorlytail-server binary on bluepine and restart the service.
#   deploy/bluepine/deploy.sh path/to/whorlytail-server SHA256
# SHA256 is the checksum the CI artifact was published with. The binary is checked against it here and
# again on bluepine after it was copied. The binary it replaces is kept next to it as
# whorlytail-server.prev-<first 8 hex digits of its sha256>, and the deploy stops before installing anything
# if the accounts database holds accounts that the new schema could not take over (see
# refuse-old-schema-with-accounts.py). Run from a machine that can `ssh bluepine`. Safe to run again.
set -euo pipefail

binary=${1:?usage: deploy.sh path/to/whorlytail-server SHA256}
expected=${2:?usage: deploy.sh path/to/whorlytail-server SHA256}
here=$(cd "$(dirname "$0")" && pwd)
host=bluepine

if [[ ! $expected =~ ^[0-9a-f]{64}$ ]]; then
  echo "deploy.sh: SHA256 must be 64 lowercase hex digits" >&2
  exit 2
fi

actual=$(sha256sum "$binary" | cut -d ' ' -f 1)
if [ "$actual" != "$expected" ]; then
  echo "deploy.sh: $binary has sha256 $actual, not the expected $expected" >&2
  exit 1
fi

scp -q "$binary" "$host:/tmp/whorlytail-server.new"
scp -q "$here/whorlytail-server.service" "$host:/tmp/whorlytail-server.service"
scp -q "$here/server.env.template" "$host:/tmp/whorlytail-server.env"
scp -q "$here/config.yaml" "$host:/tmp/whorlytail-config.yaml"
scp -q "$here/refuse-old-schema-with-accounts.py" "$host:/tmp/whorlytail-refuse-old-schema.py"

ssh "$host" sudo bash -euo pipefail -s -- "$expected" <<'REMOTE'
expected=$1
live=/srv/whorlytail/app/bin/whorlytail-server
trap 'rm -f /tmp/whorlytail-server.new /tmp/whorlytail-server.service /tmp/whorlytail-server.env /tmp/whorlytail-config.yaml /tmp/whorlytail-refuse-old-schema.py' EXIT

# What arrived is what was checked
arrived=$(sha256sum /tmp/whorlytail-server.new | cut -d ' ' -f 1)
if [ "$arrived" != "$expected" ]; then
  echo "deploy.sh: the copy on bluepine has sha256 $arrived, not $expected; nothing was installed" >&2
  exit 1
fi

# Nothing below runs if the database could not be taken over
if [ -e /srv/whorlytail/data/accounts.sqlite ]; then
  sudo -u whorlytail python3 /tmp/whorlytail-refuse-old-schema.py /srv/whorlytail/data/accounts.sqlite
fi

# The binary being replaced stays, named by its checksum, so that a rollback is a copy
if [ -e "$live" ]; then
  previous=$live.prev-$(sha256sum "$live" | cut -c 1-8)
  [ -e "$previous" ] || cp -p "$live" "$previous"
  echo "previous binary kept as $previous"
fi

# The service user may read and run its code but not change it.
install -d -o root -g whorlytail -m 0750 /srv/whorlytail/app /srv/whorlytail/app/bin
install -o root -g root -m 0755 /tmp/whorlytail-server.new "$live"
# The settings file is committed, so the repo's copy is the live one and is replaced every time.
install -o root -g whorlytail -m 0640 /tmp/whorlytail-config.yaml /srv/whorlytail/app/config.yaml

# /etc/whorlytail also holds the data volume key; leave the directory's mode alone.
[ -d /etc/whorlytail ] || install -d -o root -g root -m 0700 /etc/whorlytail
# Keep an existing env file: it is the live configuration.
if [ ! -e /etc/whorlytail/server.env ]; then
  install -o root -g whorlytail -m 0640 /tmp/whorlytail-server.env /etc/whorlytail/server.env
else
  # Variables added to the template since the file was made are appended with the
  # template's value. Existing values are never changed.
  while IFS= read -r line; do
    case $line in
      [A-Z]*=*)
        key=${line%%=*}
        grep -q "^$key=" /etc/whorlytail/server.env || printf '%s\n' "$line" >> /etc/whorlytail/server.env
        ;;
    esac
  done < /tmp/whorlytail-server.env
fi

install -d -o whorlytail -g whorlytail -m 0750 /srv/whorlytail/data/tenants
install -o root -g root -m 0644 /tmp/whorlytail-server.service /etc/systemd/system/whorlytail-server.service

systemctl daemon-reload
systemctl enable whorlytail-server.service
systemctl restart whorlytail-server.service
sleep 2
systemctl --no-pager --lines=5 status whorlytail-server.service || true
installed=$(sha256sum "$live" | cut -d ' ' -f 1)
echo "installed $live sha256 $installed"
if ! systemctl is-active --quiet whorlytail-server.service; then
  echo "deploy.sh: whorlytail-server is not running after the restart; see journalctl -u whorlytail-server" >&2
  echo "deploy.sh: to go back, copy ${previous:-the previous binary} over $live and restart" >&2
  exit 1
fi
REMOTE
