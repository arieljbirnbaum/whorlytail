#!/usr/bin/env bash
# classify-server-paths.sh EVENT BASE HEAD
#
# Prints server=true or server=false. EVENT is pull_request. BASE and HEAD are
# the pull request SHAs. A path that can change the preview server binary or
# the preview server config prints server=true.
set -euo pipefail

if [ "$#" -ne 3 ]; then
  echo "usage: classify-server-paths.sh EVENT BASE HEAD" >&2
  exit 2
fi

event=$1
base=$2
head=$3

if [ -z "$event" ] || [ -z "$base" ] || [ -z "$head" ]; then
  echo "classify-server-paths.sh: EVENT, BASE, and HEAD must be non-empty" >&2
  exit 2
fi

if [ "$event" != "pull_request" ]; then
  echo "classify-server-paths.sh: EVENT must be pull_request" >&2
  exit 2
fi

paths_file=$(mktemp)
trap 'rm -f "$paths_file"' EXIT

diff_status=0
git diff --name-only --no-renames -z "$base"..."$head" >"$paths_file" || diff_status=$?
if [ "$diff_status" -ne 0 ]; then
  echo "classify-server-paths.sh: git diff failed; treating as a server change" >&2
  printf '%s\n' "server=true"
  exit 0
fi

if [ ! -s "$paths_file" ]; then
  printf '%s\n' "server=true"
  exit 0
fi

path_needs_server() {
  local path=$1
  case "$path" in
    core/README.md|core/CHANGELOG.md)
      return 0
      ;;
    *.md)
      return 1
      ;;
    core/*|server/*|wire/*|deploy/server/*|deploy/preview/config.yaml|cabal.project|*.cabal)
      return 0
      ;;
    *)
      return 1
      ;;
  esac
}

server=false
while IFS= read -r -d '' path || [ -n "${path:-}" ]; do
  [ -z "${path:-}" ] && continue
  if path_needs_server "$path"; then
    server=true
    break
  fi
done <"$paths_file"

printf '%s\n' "server=$server"
exit 0
