#!/usr/bin/env bash
# Print PATH as an absolute path, without changing the caller's directory.
#   deploy/site/absolute.sh PATH
set -euo pipefail

if [ "$#" -ne 1 ]; then
  echo "absolute.sh: usage: absolute.sh PATH" >&2
  exit 2
fi

path=$1
if [ -z "$path" ] || [ ! -e "$path" ]; then
  echo "absolute.sh: PATH does not exist" >&2
  exit 1
fi

directory=$(cd "$(dirname "$path")" && pwd)
name=$(basename "$path")
printf '%s\n' "$directory/$name"
