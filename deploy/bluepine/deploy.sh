#!/usr/bin/env bash
# Install a whorlytail-server binary on bluepine and restart the service.
#   deploy/bluepine/deploy.sh path/to/whorlytail-server
# Run from a machine that can `ssh bluepine`. Safe to run again.
set -euo pipefail

binary=${1:?usage: deploy.sh path/to/whorlytail-server}
here=$(cd "$(dirname "$0")" && pwd)
host=bluepine

scp -q "$binary" "$host:/tmp/whorlytail-server.new"
scp -q "$here/whorlytail-server.service" "$host:/tmp/whorlytail-server.service"
scp -q "$here/server.env.template" "$host:/tmp/whorlytail-server.env"
scp -q "$here/config.yaml" "$host:/tmp/whorlytail-config.yaml"

ssh "$host" sudo bash -euo pipefail -s <<'REMOTE'
# The service user may read and run its code but not change it.
install -d -o root -g whorlytail -m 0750 /srv/whorlytail/app /srv/whorlytail/app/bin
install -o root -g root -m 0755 /tmp/whorlytail-server.new /srv/whorlytail/app/bin/whorlytail-server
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
rm -f /tmp/whorlytail-server.new /tmp/whorlytail-server.service /tmp/whorlytail-server.env /tmp/whorlytail-config.yaml

systemctl daemon-reload
systemctl enable whorlytail-server.service
systemctl restart whorlytail-server.service
sleep 2
systemctl --no-pager --lines=5 status whorlytail-server.service
REMOTE
