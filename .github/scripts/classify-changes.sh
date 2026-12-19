#!/usr/bin/env bash
# classify-changes.sh EVENT BASE HEAD
#
# Prints code=true or code=false. EVENT is pull_request, push, or
# workflow_dispatch. Only pull_request classifies the BASE...HEAD tree;
# push and workflow_dispatch always print code=true so master and a
# manual run still exercise the full suite and keep an arm64 artifact.
set -euo pipefail

if [ "$#" -ne 3 ]; then
  echo "usage: classify-changes.sh EVENT BASE HEAD" >&2
  exit 2
fi

event=$1
base=$2
head=$3
zeros=0000000000000000000000000000000000000000

if [ -z "$event" ] || [ -z "$base" ] || [ -z "$head" ]; then
  echo "classify-changes.sh: EVENT, BASE, and HEAD must be non-empty" >&2
  exit 2
fi

if [ "$event" != "pull_request" ]; then
  printf '%s\n' "code=true"
  exit 0
fi

if [ "$base" = "$zeros" ]; then
  printf '%s\n' "code=true"
  exit 0
fi

paths_file=$(mktemp)
trap 'rm -f "$paths_file"' EXIT

diff_status=0
git diff --name-only --no-renames -z "$base"..."$head" >"$paths_file" || diff_status=$?
if [ "$diff_status" -ne 0 ]; then
  echo "classify-changes.sh: git diff failed; treating as code" >&2
  printf '%s\n' "code=true"
  exit 0
fi

if [ ! -s "$paths_file" ]; then
  printf '%s\n' "code=true"
  exit 0
fi

path_is_non_code() {
  local path=$1
  case "$path" in
    docs/*|.cursor/*|.vscode/*|LICENSE)
      return 0
      ;;
    # Cabal extra-doc-files for the core package. A rename or delete
    # must still run core CI.
    core/README.md|core/CHANGELOG.md)
      return 1
      ;;
    *.md)
      return 0
      ;;
    *)
      return 1
      ;;
  esac
}

code=false
while IFS= read -r -d '' path || [ -n "${path:-}" ]; do
  [ -z "${path:-}" ] && continue
  if ! path_is_non_code "$path"; then
    code=true
    break
  fi
done <"$paths_file"

printf '%s\n' "code=$code"
exit 0
