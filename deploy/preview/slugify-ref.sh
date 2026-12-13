#!/usr/bin/env bash
# Turn a git ref name into a URL path slug for the preview site.
#   deploy/preview/slugify-ref.sh REF_NAME
# Lowercase ASCII, non-alphanumerics become hyphens, length at most 48.
set -euo pipefail

if [ "$#" -ne 1 ]; then
  echo "usage: slugify-ref.sh REF_NAME" >&2
  exit 2
fi

raw=$1
if [ -z "$raw" ]; then
  echo "slugify-ref.sh: REF_NAME must be non-empty" >&2
  exit 2
fi

slug=$(printf '%s' "$raw" | tr '[:upper:]' '[:lower:]' | sed -E 's/[^a-z0-9]+/-/g; s/^-+//; s/-+$//; s/-{2,}/-/g')
slug=${slug:0:48}
slug=${slug%-}

if [ -z "$slug" ]; then
  echo "slugify-ref.sh: REF_NAME produced an empty slug" >&2
  exit 2
fi
if [[ ! $slug =~ ^[a-z0-9]([a-z0-9-]*[a-z0-9])?$ ]] && [[ ! $slug =~ ^[a-z0-9]$ ]]; then
  echo "slugify-ref.sh: REF_NAME produced an invalid slug" >&2
  exit 2
fi

printf '%s\n' "$slug"
