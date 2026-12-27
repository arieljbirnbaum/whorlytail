#!/usr/bin/env bash
# Run a command that needs SSH to the preview host.
#   deploy/preview/with-ssh.sh COMMAND [ARGUMENT...]
# Writes SSH_PRIVATE_KEY and SSH_KNOWN_HOSTS to files that exist only while COMMAND runs, and
# gives it SSH_IDENTITY_FILE and SSH_KNOWN_HOSTS_FILE instead of the key itself.
set -euo pipefail

if [ "$#" -lt 1 ]; then
  echo "usage: with-ssh.sh COMMAND [ARGUMENT...]" >&2
  exit 2
fi
for name in SSH_PRIVATE_KEY SSH_KNOWN_HOSTS; do
  if [ -z "${!name-}" ]; then
    echo "with-ssh.sh: $name is unset. Set it on the preview environment." >&2
    exit 2
  fi
done

umask 077
ssh_files=$(mktemp -d)
trap 'rm -rf "$ssh_files"' EXIT
printf '%s\n' "$SSH_PRIVATE_KEY" >"$ssh_files/key"
printf '%s\n' "$SSH_KNOWN_HOSTS" >"$ssh_files/known_hosts"
unset SSH_PRIVATE_KEY SSH_KNOWN_HOSTS
export SSH_IDENTITY_FILE=$ssh_files/key
export SSH_KNOWN_HOSTS_FILE=$ssh_files/known_hosts
"$@"
