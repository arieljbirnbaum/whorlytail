#!/usr/bin/env bash
# Print the path of the API that the client at /r/SLUG/app/ talks to.
#   deploy/site/preview-api-path.sh SLUG
# A pull request slug has its own API. Every other slug uses the shared one, which has no path.
set -euo pipefail

if [ "$#" -ne 1 ]; then
  echo "preview-api-path.sh: usage: preview-api-path.sh SLUG" >&2
  exit 2
fi

if [[ $1 =~ ^pr-[1-9][0-9]*$ ]]; then
  printf '%s\n' "/r/$1"
else
  printf '\n'
fi
