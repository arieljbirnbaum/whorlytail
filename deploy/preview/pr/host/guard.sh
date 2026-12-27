#!/bin/bash
# Holds the host lock while a playbook runs, in a unit of its own that tasks/take-lock.yml starts.
# If the playbook ends in the middle of a change, however it ends, this puts the host back.
#   guard.sh PLAYBOOK_PID PLAYBOOK_SCOPE SNAPSHOT_DIR
set -euo pipefail

playbook_pid=$1
playbook_scope=$2
snapshot_dir=$3

systemd-notify --ready
tail --pid="$playbook_pid" --sleep-interval=0.2 --follow /dev/null
[ -e "$snapshot_dir" ] || exit 0

echo "the playbook ended in the middle of a change; putting back what was there before"
# A task goes on without its playbook, and could undo what follows.
systemctl kill --signal=KILL "$playbook_scope" || true
systemctl stop "$playbook_scope" || true
cd "$(dirname "$0")"
exec /usr/bin/ansible-playbook roll-back.yml
