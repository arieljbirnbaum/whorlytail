#!/usr/bin/env bash
# Issue an invite on the preview host, sign up, and load a small demo plan.
#   deploy/preview/seed-demo.sh API_ORIGIN SERVER_NAME USERNAME TIME_ZONE
# Reads the account password as one line from stdin. The invite stays on this
# machine only for the seed call and is not printed.
set -euo pipefail

if [ "$#" -ne 4 ]; then
  echo "usage: seed-demo.sh API_ORIGIN SERVER_NAME USERNAME TIME_ZONE" >&2
  exit 2
fi

api_origin=$1
server_name=$2
username=$3
time_zone=$4

here=$(cd "$(dirname "$0")" && pwd)

password=$(cat)
case $password in
  ''|*$'\n'*)
    echo "seed-demo.sh: password must be a single non-empty line on stdin" >&2
    exit 2
    ;;
esac

invite=$("$here/pr/run-on-host.sh" issue-invite shared)
case $invite in
  ''|*$'\n'*)
    echo "seed-demo.sh: the host did not return a single-line code" >&2
    exit 1
    ;;
esac

printf '%s\n%s\n' "$invite" "$password" | python3 "$here/seed-fixtures.py" \
  "$api_origin" \
  "$server_name" \
  "$username" \
  "$time_zone"
