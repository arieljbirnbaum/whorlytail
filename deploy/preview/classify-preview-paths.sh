#!/usr/bin/env bash
# classify-preview-paths.sh BASE HEAD
#
# Prints preview=true or preview=false, then server=true or server=false, for the pull request
# diff BASE...HEAD in the current directory. preview=true when it touches web/, server/ or
# deploy/, or anything else that classify-server-paths.sh counts as a server change. Markdown
# does not count. server=true when the pull request needs the server built from its own head.
set -euo pipefail

if [ "$#" -ne 2 ] || [ -z "$1" ] || [ -z "$2" ]; then
  echo "usage: classify-preview-paths.sh BASE HEAD" >&2
  exit 2
fi

base=$1
head=$2
here=$(cd "$(dirname "$0")" && pwd)

server=$("$here/classify-server-paths.sh" pull_request "$base" "$head")
preview=preview=false
if [ "$server" = "server=true" ]; then
  preview=preview=true
else
  changed=$(git diff --name-only --no-renames "$base"..."$head" -- web server deploy ':(exclude)*.md')
  if [ -n "$changed" ]; then
    preview=preview=true
  fi
fi

printf '%s\n' "$preview" "$server"
