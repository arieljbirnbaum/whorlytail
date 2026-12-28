#!/usr/bin/env bash
# Post or replace the sticky preview comment on one pull request.
#   deploy/preview/pr-comment.sh REPOSITORY PR_NUMBER COMMIT PREVIEW_ORIGIN
set -euo pipefail

if [ "$#" -ne 4 ]; then
  echo "usage: pr-comment.sh REPOSITORY PR_NUMBER COMMIT PREVIEW_ORIGIN" >&2
  exit 2
fi

repository=$1
pr_number=$2
commit=$3
origin=$4
marker='<!-- whorlytail-preview -->'

if [[ ! $repository =~ ^[A-Za-z0-9._-]+/[A-Za-z0-9._-]+$ ]]; then
  echo "pr-comment.sh: REPOSITORY must be owner/name" >&2
  exit 2
fi
if [[ ! $pr_number =~ ^[1-9][0-9]*$ ]]; then
  echo "pr-comment.sh: PR_NUMBER must be a positive integer" >&2
  exit 2
fi
if [[ ! $commit =~ ^[0-9a-f]{40}$ ]]; then
  echo "pr-comment.sh: COMMIT must be 40 lowercase hex digits" >&2
  exit 2
fi
if [[ ! $origin =~ ^https://[a-z0-9.-]+$ ]]; then
  echo "pr-comment.sh: PREVIEW_ORIGIN must be https://host" >&2
  exit 2
fi

body=$(cat <<EOF2
${marker}
Preview: ${origin}/
The page answers from sample data in the browser.

Live API: ${origin}/?api=live
The page uses this pull request's own server instead. It has no sign-in screen yet, so it shows as signed out there.

Commit: \`${commit}\`. Dokploy starts it in the background, so it can take a minute to appear.
EOF2
)

if ! comments_json=$(gh api --paginate "repos/${repository}/issues/${pr_number}/comments?per_page=100"); then
  echo "pr-comment.sh: could not list comments on pull request ${pr_number}" >&2
  exit 1
fi

comment_id=$(printf '%s\n' "$comments_json" | jq -sr --arg marker "$marker" '
  add
  | map(select(.user.login == "github-actions[bot]" and (.body | contains($marker))))
  | if length == 0 then empty else .[0].id end
')

payload=$(jq -n --arg body "$body" '{body: $body}')
if [ -n "$comment_id" ]; then
  printf '%s\n' "$payload" | gh api --method PATCH "repos/${repository}/issues/comments/${comment_id}" --input - >/dev/null
  echo "updated preview comment ${comment_id} on pull request ${pr_number}"
else
  printf '%s\n' "$payload" | gh api --method POST "repos/${repository}/issues/${pr_number}/comments" --input - >/dev/null
  echo "posted preview comment on pull request ${pr_number}"
fi
