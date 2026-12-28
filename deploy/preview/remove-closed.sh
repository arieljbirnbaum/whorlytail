#!/usr/bin/env bash
# Delete the Dokploy preview of every closed pull request, and say so in its comment.
#   deploy/preview/remove-closed.sh REPOSITORY
# Needs the settings of dokploy-preview.sh, and gh with write access to pull requests.
set -euo pipefail

if [ "$#" -ne 1 ]; then
  echo "usage: remove-closed.sh REPOSITORY" >&2
  exit 2
fi

repository=$1
here=$(dirname "$0")

tags=$("$here/dokploy-preview.sh" tags)
for tag in $tags; do
  number=${tag#pr-}
  state=$(gh api "repos/$repository/pulls/$number" --jq .state)
  if [ "$state" = "closed" ]; then
    "$here/dokploy-preview.sh" remove "$tag"
    "$here/pr-comment.sh" removed "$repository" "$number"
  fi
done
