#!/usr/bin/env bash
# resolve-pr.sh REPOSITORY HEAD_SHA HEAD_REPOSITORY
#
# Prints skip, number, head, base, and slug for the open same-repo pull
# request whose head is HEAD_SHA. SLUG is pr-<number>. Fork heads refuse.
# A head that is no longer an open pull request prints skip=true.
set -euo pipefail

if [ "$#" -ne 3 ]; then
  echo "usage: resolve-pr.sh REPOSITORY HEAD_SHA HEAD_REPOSITORY" >&2
  exit 2
fi

repository=$1
head_sha=$2
head_repository=$3

if [ -z "$repository" ] || [ -z "$head_sha" ] || [ -z "$head_repository" ]; then
  echo "resolve-pr.sh: REPOSITORY, HEAD_SHA, and HEAD_REPOSITORY must be non-empty" >&2
  exit 2
fi
if [[ ! $head_sha =~ ^[0-9a-f]{40}$ ]]; then
  echo "resolve-pr.sh: HEAD_SHA must be 40 lowercase hex digits" >&2
  exit 2
fi
if [ "$head_repository" != "$repository" ]; then
  echo "resolve-pr.sh: head repository ${head_repository} is not ${repository}; fork pull requests are not previewed" >&2
  exit 1
fi

if ! pulls_json=$(gh api "repos/${repository}/commits/${head_sha}/pulls"); then
  echo "resolve-pr.sh: could not list pull requests for ${head_sha}" >&2
  exit 1
fi

resolved=$(printf '%s\n' "$pulls_json" | jq -r --arg repository "$repository" --arg head_sha "$head_sha" '
  [
    .[]
    | select(.state == "open")
    | select(.head.sha == $head_sha)
    | select(.head.repo.full_name == $repository)
    | select(.base.repo.full_name == $repository)
  ]
  | if length == 0 then empty
    else .[0]
    | [.number, .head.sha, .base.sha]
    | @tsv
    end
')

if [ -z "$resolved" ]; then
  printf '%s\n' "skip=true"
  printf '%s\n' "number="
  printf '%s\n' "head=$head_sha"
  printf '%s\n' "base="
  printf '%s\n' "slug="
  exit 0
fi

IFS=$'\t' read -r number resolved_head base_sha <<<"$resolved"
if [ -z "$number" ] || [ -z "$resolved_head" ] || [ -z "$base_sha" ]; then
  echo "resolve-pr.sh: pull request payload for ${head_sha} is incomplete" >&2
  exit 1
fi
if [ "$resolved_head" != "$head_sha" ]; then
  echo "resolve-pr.sh: pull request head ${resolved_head} is not ${head_sha}" >&2
  exit 1
fi

printf '%s\n' "skip=false"
printf 'number=%s\n' "$number"
printf 'head=%s\n' "$head_sha"
printf 'base=%s\n' "$base_sha"
printf 'slug=pr-%s\n' "$number"
