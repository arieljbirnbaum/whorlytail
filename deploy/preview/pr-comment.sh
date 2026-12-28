#!/usr/bin/env bash
# The sticky preview comment on one pull request.
#   deploy/preview/pr-comment.sh deployed REPOSITORY PR_NUMBER COMMIT PREVIEW_ORIGIN   post or replace it
#   deploy/preview/pr-comment.sh removed REPOSITORY PR_NUMBER   replace its links, if there is one
set -euo pipefail

usage() {
  echo "usage: pr-comment.sh deployed REPOSITORY PR_NUMBER COMMIT PREVIEW_ORIGIN | removed REPOSITORY PR_NUMBER" >&2
  exit 2
}

case ${1-} in
  deployed) [ "$#" -eq 5 ] || usage ;;
  removed) [ "$#" -eq 3 ] || usage ;;
  *) usage ;;
esac

state=$1
repository=$2
pr_number=$3
marker='<!-- whorlytail-preview -->'

if [[ ! $repository =~ ^[A-Za-z0-9._-]+/[A-Za-z0-9._-]+$ ]]; then
  echo "pr-comment.sh: REPOSITORY must be owner/name" >&2
  exit 2
fi
if [[ ! $pr_number =~ ^[1-9][0-9]*$ ]]; then
  echo "pr-comment.sh: PR_NUMBER must be a positive integer" >&2
  exit 2
fi

if [ "$state" = "removed" ]; then
  body="$marker"$'\n'"This pull request is closed, so its preview is removed."
else
  commit=$4
  origin=$5
  if [[ ! $commit =~ ^[0-9a-f]{40}$ ]]; then
    echo "pr-comment.sh: COMMIT must be 40 lowercase hex digits" >&2
    exit 2
  fi
  if [[ ! $origin =~ ^https://[a-z0-9.-]+$ ]]; then
    echo "pr-comment.sh: PREVIEW_ORIGIN must be https://host" >&2
    exit 2
  fi
  body=$(cat <<EOF
${marker}
Preview: ${origin}/
The page answers from sample data in the browser.

Live API: ${origin}/?api=live
The page uses this pull request's own server instead. It starts without accounts, and deploy/preview/README.md says how to get an invite.

Built from the test merge of \`${commit}\` into the base branch. Dokploy starts it in the background, so it can take a minute to appear.
EOF
)
fi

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
elif [ "$state" = "removed" ]; then
  echo "no preview comment on pull request ${pr_number}"
else
  printf '%s\n' "$payload" | gh api --method POST "repos/${repository}/issues/${pr_number}/comments" --input - >/dev/null
  echo "posted preview comment on pull request ${pr_number}"
fi
