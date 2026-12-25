#!/usr/bin/env bash
# Reseed the preview demo account when DEMO_PASSWORD is set.
#   deploy/preview/ensure-demo.sh SERVER_NAME USERNAME TIME_ZONE
# DEMO_PASSWORD is read from the environment, never from argv. When it is
# unset or empty, the existing demo account is left intact.
set -euo pipefail

if [ "$#" -ne 3 ]; then
  echo "usage: ensure-demo.sh SERVER_NAME USERNAME TIME_ZONE" >&2
  exit 2
fi

server_name=$1
username=$2
time_zone=$3

if [ -z "$server_name" ] || [ -z "$username" ] || [ -z "$time_zone" ]; then
  echo "ensure-demo.sh: SERVER_NAME, USERNAME, and TIME_ZONE must be non-empty" >&2
  exit 2
fi

if [ -z "${DEMO_PASSWORD-}" ]; then
  echo "DEMO_PASSWORD is unset; leaving the existing demo account intact"
  exit 0
fi

password=$DEMO_PASSWORD
unset DEMO_PASSWORD
case $password in
  ''|*$'\n'*)
    echo "ensure-demo.sh: DEMO_PASSWORD must be a single non-empty line" >&2
    exit 2
    ;;
esac
password_length=${#password}
if [ "$password_length" -lt 8 ] || [ "$password_length" -gt 255 ]; then
  echo "ensure-demo.sh: DEMO_PASSWORD must be 8 to 255 characters" >&2
  exit 2
fi

here=$(cd "$(dirname "$0")" && pwd)

set +e
delete_err=$(mktemp)
"$here/delete-account.sh" "$username" >"$delete_err" 2>&1
delete_status=$?
set -e
if [ "$delete_status" -eq 0 ]; then
  echo "removed existing account before seed"
else
  if grep -Fq 'there is no account named' "$delete_err"; then
    echo "account was not present; continuing with seed"
  else
    cat "$delete_err" >&2
    rm -f "$delete_err"
    exit "$delete_status"
  fi
fi
rm -f "$delete_err"

printf '%s\n' "$password" | "$here/seed-demo-on-host.sh" \
  "$server_name" \
  "$username" \
  "$time_zone"
# shellcheck source=ssh-common.sh
. "$here/ssh-common.sh"
preview_ssh "rm -rf /tmp/whorlytail-preview-verify" || true
echo "reseeded demo with the preview DEMO_PASSWORD"
