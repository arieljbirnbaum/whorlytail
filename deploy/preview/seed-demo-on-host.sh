#!/usr/bin/env bash
# Issue an invite on the preview host, then seed against the loopback API there.
#   deploy/preview/seed-demo-on-host.sh API_ORIGIN SERVER_NAME USERNAME TIME_ZONE
# Reads the account password as one line from stdin. Invite is not printed.
# API_ORIGIN is a loopback address on the host, such as http://127.0.0.1:8711, so GitHub
# Actions egress never hits Cloudflare on the public preview API hostname.
set -euo pipefail

if [ "$#" -ne 4 ]; then
  echo "usage: seed-demo-on-host.sh API_ORIGIN SERVER_NAME USERNAME TIME_ZONE" >&2
  exit 2
fi

api_origin=$1
server_name=$2
username=$3
time_zone=$4

here=$(cd "$(dirname "$0")" && pwd)
# shellcheck source=ssh-common.sh
. "$here/ssh-common.sh"

password=$(cat)
case $password in
  ''|*$'\n'*)
    echo "seed-demo-on-host.sh: password must be a single non-empty line on stdin" >&2
    exit 2
    ;;
esac

preview_require_ssh
remote_dir=$(preview_ssh "mktemp -d /tmp/whorlytail-preview-seed.XXXXXX" </dev/null)
case $remote_dir in
  /tmp/whorlytail-preview-seed.*) ;;
  *)
    echo "seed-demo-on-host.sh: the host did not create a staging directory" >&2
    exit 1
    ;;
esac
trap 'preview_ssh "rm -rf $(printf "%q" "$remote_dir")" </dev/null || true' EXIT
preview_ssh "cat > $(printf '%q' "$remote_dir/seed-fixtures.py")" <"$here/seed-fixtures.py"

invite=$("$here/issue-invite.sh")
case $invite in
  ''|*$'\n'*)
    echo "seed-demo-on-host.sh: issue-invite did not return a single-line code" >&2
    exit 1
    ;;
esac

printf '%s\n%s\n' "$invite" "$password" | preview_ssh \
  "python3 $(printf '%q' "$remote_dir/seed-fixtures.py") $(printf '%q' "$api_origin") $(printf '%q' "$server_name") $(printf '%q' "$username") $(printf '%q' "$time_zone")"
