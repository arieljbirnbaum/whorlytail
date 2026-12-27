#!/usr/bin/env bash
# Run instance-on-host.sh on the preview host over SSH.
#   deploy/preview/pr/run-on-host.sh deploy PR_NUMBER shared
#   deploy/preview/pr/run-on-host.sh deploy PR_NUMBER ARTIFACT_DIR CONFIG
#   deploy/preview/pr/run-on-host.sh remove PR_NUMBER
#   deploy/preview/pr/run-on-host.sh list
#   deploy/preview/pr/run-on-host.sh issue-invite PR_NUMBER           (a secret, on stdout)
#   deploy/preview/pr/run-on-host.sh store-demo-password PR_NUMBER    (password on stdin)
#   deploy/preview/pr/run-on-host.sh store-site PR_NUMBER             (tar.gz on stdin)
#   deploy/preview/pr/run-on-host.sh collect-sites                    (tar on stdout)
#   deploy/preview/pr/run-on-host.sh list-sites
# ARTIFACT_DIR holds whorlytail-server and whorlytail-server.sha256 as CI uploads them. The
# checksum is checked here and again on the host. Uses SSH_* from the environment.
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
# shellcheck source-path=SCRIPTDIR source=../ssh-common.sh
. "$here/../ssh-common.sh"
# shellcheck source-path=SCRIPTDIR source=layout.sh
. "$here/layout.sh"

if [ "$#" -lt 1 ]; then
  echo "usage: run-on-host.sh deploy PR_NUMBER shared | deploy PR_NUMBER ARTIFACT_DIR CONFIG | remove PR_NUMBER | list | issue-invite PR_NUMBER | store-demo-password PR_NUMBER | store-site PR_NUMBER | collect-sites | list-sites" >&2
  exit 2
fi
case $1 in
  list|collect-sites|list-sites) ;;
  *) require_pr_number "${2-}" ;;
esac
preview_require_ssh

stage=$(mktemp -d)
remote_dir=
cleanup() {
  rm -rf "$stage"
  if [ -n "$remote_dir" ]; then
    preview_ssh "rm -rf $(printf '%q' "$remote_dir")" </dev/null || true
  fi
}
trap cleanup EXIT

cp "$here"/* "$stage/"
arguments=("$@")
if [ "$1" = "deploy" ] && [ "$#" -eq 4 ]; then
  artifact=$3
  config=$4
  read -r sha256 name <"$artifact/whorlytail-server.sha256"
  if [ "$name" != "whorlytail-server" ] || [[ ! $sha256 =~ ^[0-9a-f]{64}$ ]]; then
    echo "run-on-host.sh: the checksum file does not name whorlytail-server; nothing was installed" >&2
    exit 1
  fi
  if [ "$(stat -c %s "$artifact/whorlytail-server")" -gt "$upload_limit_bytes" ]; then
    echo "run-on-host.sh: the server binary is over $upload_limit_bytes bytes; nothing was installed" >&2
    exit 1
  fi
  (cd "$artifact" && sha256sum --check --quiet whorlytail-server.sha256)
  cp "$artifact/whorlytail-server" "$stage/whorlytail-server"
  cp "$config" "$stage/config.yaml"
fi

# A cancelled job leaves its directory behind, so each call also clears those of past days.
# shellcheck disable=SC2016 # the host expands these
unpack='find /tmp -maxdepth 1 -name "whorlytail-preview-pr.*" -user "$(id -u)" -mmin +1440 -exec rm -rf {} + ; directory=$(mktemp -d /tmp/whorlytail-preview-pr.XXXXXX) && tar -C "$directory" -xzf - && printf "%s\n" "$directory"'
remote_dir=$(tar -C "$stage" -czf - . | preview_ssh "$unpack")
case $remote_dir in
  /tmp/whorlytail-preview-pr.*) ;;
  *)
    echo "run-on-host.sh: the host did not create a staging directory" >&2
    remote_dir=
    exit 1
    ;;
esac

if [ -n "${sha256-}" ]; then
  arguments=(deploy "$2" "$remote_dir/whorlytail-server" "$sha256" "$remote_dir/config.yaml")
fi
preview_ssh "sudo -n bash $(printf '%q ' "$remote_dir/instance-on-host.sh" "${arguments[@]}")"
