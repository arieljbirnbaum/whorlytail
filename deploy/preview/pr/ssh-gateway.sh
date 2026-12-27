#!/bin/bash -p
# What sshd runs for every connection of the deploy account, whatever the client asked for.
# The client asks for "DIGEST COMMAND [ARGUMENT...]", as run-on-host.sh sends it. DIGEST says
# which version of the scripts the client expects. Only words of plain characters go on, to the
# one program that the account may run as root, and that checks them again.
set -euo pipefail
export PATH=/usr/sbin:/usr/bin:/sbin:/bin LC_ALL=C

here=$(dirname "$(readlink -f "$0")")
# shellcheck source-path=SCRIPTDIR source=layout.sh
. "$here/layout.sh"

refuse() {
  echo "ssh-gateway.sh: $1" >&2
  exit 2
}

request=${SSH_ORIGINAL_COMMAND-}
[ "${#request}" -le 512 ] || refuse "the command is too long"
[[ $request =~ ^[0-9a-f]{64}(\ [A-Za-z0-9._-]+)+$ ]] ||
  refuse "this account only runs the preview commands of deploy/preview/pr/run-on-host.sh"
read -r -a words <<<"$request"

[ "${words[0]}" = "$(library_digest "" "$here")" ] ||
  refuse "the preview scripts on this host differ from the ones of this commit; nothing was changed. Run deploy/preview/pr/bootstrap-host.sh install on the host, from a checkout of this commit"
exec sudo -n "$library_dir/preview-host.sh" "${words[@]:1}"
