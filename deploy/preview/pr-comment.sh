#!/usr/bin/env bash
# Post or replace the sticky preview comment on one pull request.
#   deploy/preview/pr-comment.sh REPOSITORY PR_NUMBER SLUG COMMIT SERVER_SOURCE DATASET SERVER_NAME API_URL
# SERVER_SOURCE is pull-request or shared: where the API's server binary came from. DATASET is
# a non-secret seed summary. SERVER_NAME is the preview site host. API_URL is the pull
# request's own API. The comment never includes a password or other secret.
set -euo pipefail

if [ "$#" -ne 8 ]; then
  echo "usage: pr-comment.sh REPOSITORY PR_NUMBER SLUG COMMIT SERVER_SOURCE DATASET SERVER_NAME API_URL" >&2
  exit 2
fi

repository=$1
pr_number=$2
slug=$3
commit=$4
server_source=$5
dataset=$6
server_name=$7
api_url=$8
marker='<!-- whorlytail-preview -->'

if [ -z "$repository" ] || [ -z "$pr_number" ] || [ -z "$slug" ] || [ -z "$commit" ] || [ -z "$server_source" ] || [ -z "$dataset" ] || [ -z "$server_name" ] || [ -z "$api_url" ]; then
  echo "pr-comment.sh: every argument must be non-empty" >&2
  exit 2
fi
if [[ ! $pr_number =~ ^[1-9][0-9]*$ ]]; then
  echo "pr-comment.sh: PR_NUMBER must be a positive integer" >&2
  exit 2
fi
if [[ ! $slug =~ ^[a-z0-9]([a-z0-9-]*[a-z0-9])?$ ]] && [[ ! $slug =~ ^[a-z0-9]$ ]]; then
  echo "pr-comment.sh: SLUG must be a lowercase DNS-ish label" >&2
  exit 2
fi
if [[ ! $commit =~ ^[0-9a-f]{40}$ ]]; then
  echo "pr-comment.sh: COMMIT must be 40 lowercase hex digits" >&2
  exit 2
fi
case $server_source in
  pull-request) server_note="built from this commit" ;;
  shared) server_note="the shared preview server's binary, because this pull request does not change the server" ;;
  *)
    echo "pr-comment.sh: SERVER_SOURCE must be pull-request or shared" >&2
    exit 2
    ;;
esac
case $dataset in
  *$'\n'*|*[Pp]assword*|*[Ii]nvite*)
    echo "pr-comment.sh: DATASET must be a single non-secret line" >&2
    exit 2
    ;;
esac

case $server_name in
  *[!a-z0-9.-]*|'')
    echo "pr-comment.sh: SERVER_NAME is not a server name" >&2
    exit 2
    ;;
esac

if [[ ! $api_url =~ ^https://[a-z0-9.:-]+/r/pr-${pr_number}$ ]]; then
  echo "pr-comment.sh: API_URL must be the API of pull request $pr_number" >&2
  exit 2
fi

preview_url="https://${server_name}/r/${slug}/app/"
body=$(cat <<EOF
${marker}
Preview: ${preview_url}
The page answers from sample data in the browser. Open ${preview_url}?api=live to use this pull request's own API instead. The page has no sign-in screen yet, so it shows as signed out there.

API: ${api_url}
Server: ${server_note}

Commit: \`${commit}\`

Demo account on that API: \`demo\`. ${dataset} The password is not posted here.
EOF
)

if ! comments_json=$(gh api --paginate "repos/${repository}/issues/${pr_number}/comments?per_page=100"); then
  echo "pr-comment.sh: could not list comments on pull request ${pr_number}" >&2
  exit 1
fi

comment_id=$(printf '%s\n' "$comments_json" | jq -sr --arg marker "$marker" '
  add
  | map(select(.body | contains($marker)))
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
