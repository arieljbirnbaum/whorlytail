#!/usr/bin/env bash
# Issue an invite on the preview host, then seed against the loopback API there.
#   deploy/preview/seed-demo-on-host.sh SERVER_NAME USERNAME TIME_ZONE
# Reads the account password as one line from stdin. Invite is not printed.
# API calls use http://127.0.0.1:8711 on the host so GitHub Actions egress never
# hits Cloudflare on the public preview API hostname.
set -euo pipefail

if [ "$#" -ne 3 ]; then
  echo "usage: seed-demo-on-host.sh SERVER_NAME USERNAME TIME_ZONE" >&2
  exit 2
fi

server_name=$1
username=$2
time_zone=$3
api_origin=http://127.0.0.1:8711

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
preview_ssh_put "$here/seed-fixtures.py" /tmp/whorlytail-preview-verify/seed-fixtures.py

invite=$("$here/issue-invite.sh")
case $invite in
  ''|*$'\n'*)
    echo "seed-demo-on-host.sh: issue-invite did not return a single-line code" >&2
    exit 1
    ;;
esac

printf '%s\n%s\n' "$invite" "$password" | preview_ssh \
  "python3 /tmp/whorlytail-preview-verify/seed-fixtures.py $(printf '%q' "$api_origin") $(printf '%q' "$server_name") $(printf '%q' "$username") $(printf '%q' "$time_zone")"
