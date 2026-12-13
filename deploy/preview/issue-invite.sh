#!/usr/bin/env bash
# Issue one invite on the preview server and print the code to stdout.
#   deploy/preview/issue-invite.sh
# Uses SSH_* , SERVICE_USER, ENV_FILE, and BINARY_PATH from the environment
# (the same names as the preview deploy). The invite code is a secret: do not
# paste it into tickets or chat.
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
# shellcheck source=ssh-common.sh
. "$here/ssh-common.sh"

preview_require_service
preview_require_ssh

# One ssh argument so the remote shell keeps the bash -c script intact.
preview_ssh "sudo -n bash -c 'set -a; . \"$ENV_FILE\"; set +a; exec runuser -u \"$SERVICE_USER\" -- \"$BINARY_PATH\" issue-invite'"
