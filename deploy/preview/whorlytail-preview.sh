#!/usr/bin/env bash
# The command of a pull request preview container.
#   whorlytail-preview serve        serve the site and the API on port 8080
#   whorlytail-preview healthcheck  succeed when both answer
#   whorlytail-preview COMMAND...   run another whorlytail-server command, such as issue-invite
# DOKPLOY_DEPLOY_URL is the public host name of this preview. Dokploy sets it.
set -euo pipefail

if [ "$#" -lt 1 ]; then
  echo "usage: whorlytail-preview (serve | healthcheck | COMMAND...)" >&2
  exit 2
fi

# Answers 204 only when nginx and the server behind it both run.
if [ "$1" = "healthcheck" ]; then
  exec 3<>/dev/tcp/127.0.0.1/8080
  printf 'GET /health HTTP/1.0\r\n\r\n' >&3
  read -r _ status _ <&3
  [ "$status" = "204" ]
  exit
fi

host=${DOKPLOY_DEPLOY_URL-}
if [[ ! $host =~ ^[a-z0-9.-]+$ ]]; then
  echo "whorlytail-preview: DOKPLOY_DEPLOY_URL must be the host name of this preview" >&2
  exit 2
fi

umask 077
export WHORLYTAIL_PORT=8081
export WHORLYTAIL_ACCOUNTS_DB=/data/whorlytail.db
export WHORLYTAIL_TENANTS_DIR=/data/tenants
export WHORLYTAIL_SERVER_NAME=$host
export WHORLYTAIL_ALLOWED_ORIGIN=https://$host
export WHORLYTAIL_CONFIG=/tmp/whorlytail-config.yaml
export WHORLYTAIL_MAIL_CAPTURE=/data/mail.txt
config=$(mktemp)
sed "s|__APP_ORIGIN__|https://$host|" /etc/whorlytail/config.yaml > "$config"
mv "$config" "$WHORLYTAIL_CONFIG"
mkdir -p "$WHORLYTAIL_TENANTS_DIR"

if [ "$1" != "serve" ]; then
  exec whorlytail-server "$@"
fi

stopped=false
trap 'stopped=true' TERM INT
whorlytail-server serve &
server=$!
nginx -e stderr -c /etc/whorlytail/nginx.conf &
site=$!

# One without the other is not a preview, so the container ends with the first that does.
wait -n || true
kill -TERM "$server" "$site" 2>/dev/null || true
wait || true
if [ "$stopped" != "true" ]; then
  echo "whorlytail-preview: the server or nginx ended by itself" >&2
  exit 1
fi
