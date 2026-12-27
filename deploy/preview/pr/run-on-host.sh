#!/usr/bin/env bash
# Run a command of preview-host.sh on the preview host over SSH.
#   deploy/preview/pr/run-on-host.sh deploy PR_NUMBER shared
#   deploy/preview/pr/run-on-host.sh deploy PR_NUMBER ARTIFACT_DIR CONFIG
#   deploy/preview/pr/run-on-host.sh deploy-shared ARTIFACT_DIR CONFIG
#   deploy/preview/pr/run-on-host.sh COMMAND [ARGUMENT...]
# preview-host.sh lists the other commands, which go to the host as they are.
# ARTIFACT_DIR holds whorlytail-server and whorlytail-server.sha256 as CI uploads them. The
# checksum is checked here and again on the host. Uses SSH_* from the environment.
# The host refuses when its installed scripts are not the ones of this checkout.
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
# shellcheck source-path=SCRIPTDIR source=../ssh-common.sh
. "$here/../ssh-common.sh"
# shellcheck source-path=SCRIPTDIR source=layout.sh
. "$here/layout.sh"

if [ "$#" -lt 1 ]; then
  echo "usage: run-on-host.sh deploy PR_NUMBER shared | deploy PR_NUMBER ARTIFACT_DIR CONFIG | deploy-shared ARTIFACT_DIR CONFIG | COMMAND [ARGUMENT...]" >&2
  exit 2
fi
preview_require_ssh
digest=$(library_digest "$here/../../.." "")

ask_host() {
  preview_ssh "$digest $*"
}

# Sends the binary and the config of ARTIFACT_DIR and CONFIG as the input of the command.
send_server() {
  local artifact=$1
  local config=$2
  local sha256
  local name
  shift 2
  read -r sha256 name <"$artifact/whorlytail-server.sha256"
  if [ "$name" != "whorlytail-server" ] || [[ ! $sha256 =~ ^[0-9a-f]{64}$ ]]; then
    echo "run-on-host.sh: the checksum file does not name whorlytail-server; nothing was installed" >&2
    exit 1
  fi
  (cd "$artifact" && sha256sum --check --quiet whorlytail-server.sha256)
  cat "$artifact/whorlytail-server" "$config" |
    ask_host "$@" "$sha256" "$(stat -L -c %s "$artifact/whorlytail-server")" \
      "$(sha256sum <"$config" | cut -d ' ' -f 1)" "$(stat -L -c %s "$config")"
}

case $1:$# in
  deploy:4) send_server "$3" "$4" deploy "$2" ;;
  deploy-shared:3) send_server "$2" "$3" deploy-shared ;;
  store-site:* | seed:* | verify-cookie:*) ask_host "$@" ;;
  *) ask_host "$@" </dev/null ;;
esac
