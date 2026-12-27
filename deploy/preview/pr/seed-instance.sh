#!/usr/bin/env bash
# Sign up the demo account in one pull request's new databases and load the sample data.
#   deploy/preview/pr/seed-instance.sh PR_NUMBER SERVER_NAME USERNAME TIME_ZONE
# Uses DEMO_PASSWORD when it is set. Otherwise it generates a password and stores it in a
# root-only file on the host. The password is never printed. Uses SSH_* from the environment.
set -euo pipefail

if [ "$#" -ne 4 ]; then
  echo "usage: seed-instance.sh PR_NUMBER SERVER_NAME USERNAME TIME_ZONE" >&2
  exit 2
fi

here=$(cd "$(dirname "$0")" && pwd)
# shellcheck source-path=SCRIPTDIR source=layout.sh
. "$here/layout.sh"

pr_number=$1
server_name=$2
username=$3
time_zone=$4
require_pr_number "$pr_number"

password=${DEMO_PASSWORD-}
unset DEMO_PASSWORD
if [ -z "$password" ]; then
  password=$(python3 -c 'import secrets; print(secrets.token_urlsafe(24))')
  printf '%s\n' "$password" | "$here/run-on-host.sh" store-demo-password "$pr_number"
fi
case $password in
  *$'\n'*)
    echo "seed-instance.sh: DEMO_PASSWORD must be a single line" >&2
    exit 2
    ;;
esac
if [ "${#password}" -lt 8 ] || [ "${#password}" -gt 255 ]; then
  echo "seed-instance.sh: DEMO_PASSWORD must be 8 to 255 characters" >&2
  exit 2
fi

SERVICE_USER=$preview_user
ENV_FILE=$(instance_env "$pr_number")
BINARY_PATH=$(instance_binary "$pr_number")
export SERVICE_USER ENV_FILE BINARY_PATH
printf '%s\n' "$password" | "$here/../seed-demo-on-host.sh" \
  "http://127.0.0.1:$(instance_port "$pr_number")" \
  "$server_name" \
  "$username" \
  "$time_zone"
