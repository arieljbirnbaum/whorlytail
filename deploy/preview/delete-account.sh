#!/usr/bin/env bash
# Delete one account on the preview server for good.
#   deploy/preview/delete-account.sh USERNAME
# Uses SSH_* , SERVICE_USER, ENV_FILE, and BINARY_PATH from the environment
# (the same names as the preview deploy).
set -euo pipefail

if [ "$#" -ne 1 ]; then
  echo "usage: delete-account.sh USERNAME" >&2
  exit 2
fi

username=$1
case $username in
  ''|*[[:space:]]*|*[![:alnum:]._-]*)
    echo "delete-account.sh: USERNAME must be a non-empty account name" >&2
    exit 2
    ;;
esac

here=$(cd "$(dirname "$0")" && pwd)
# shellcheck source=ssh-common.sh
. "$here/ssh-common.sh"

preview_require_service
preview_require_ssh

# One ssh argument so the remote shell keeps the bash -c script intact.
preview_ssh "sudo -n bash -c 'set -a; . \"$ENV_FILE\"; set +a; exec runuser -u \"$SERVICE_USER\" -- \"$BINARY_PATH\" delete-account $(printf '%q' "$username") --confirm'"
