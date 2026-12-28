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

# The comment comes first: once the preview is gone, a later run would not find its tag to retry.
remove_if_closed() {
  local tag=$1 number=${1#pr-} state
  state=$(gh api "repos/$repository/pulls/$number" --jq .state) || return
  if [ "$state" = "closed" ]; then
    "$here/pr-comment.sh" removed "$repository" "$number" && "$here/dokploy-preview.sh" remove "$tag"
  fi
}

tags=$("$here/dokploy-preview.sh" tags)
failed=()
for tag in $tags; do
  remove_if_closed "$tag" || failed+=("$tag")
done
if [ "${#failed[@]}" -ne 0 ]; then
  echo "remove-closed.sh: failed for ${failed[*]}" >&2
  exit 1
fi
