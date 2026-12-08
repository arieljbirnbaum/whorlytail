#!/usr/bin/env bash
# green-checks-run.sh REPOSITORY COMMIT RUN_LIMIT OUTCOME
#
# A push to the default branch builds and skips checks, so that run cannot
# say the checks passed. Walk the newest RUN_LIMIT CI runs and take the
# newest pull_request or workflow_dispatch run whose head commit tree equals
# COMMIT's tree. That run must have succeeded.
# OUTCOME is the refusal clause, such as "nothing was installed".
set -euo pipefail

if [ "$#" -ne 4 ]; then
  echo "usage: green-checks-run.sh REPOSITORY COMMIT RUN_LIMIT OUTCOME" >&2
  exit 2
fi

repository=$1
commit=$2
run_limit=$3
outcome=$4

if [ -z "$repository" ] || [ -z "$commit" ] || [ -z "$outcome" ]; then
  echo "green-checks-run.sh: REPOSITORY, COMMIT, and OUTCOME must be non-empty" >&2
  exit 2
fi
if [[ ! $run_limit =~ ^[1-9][0-9]*$ ]]; then
  echo "green-checks-run.sh: RUN_LIMIT must be a positive integer" >&2
  exit 2
fi

if ! commit_tree=$(gh api "repos/${repository}/commits/${commit}" --jq .commit.tree.sha); then
  echo "green-checks-run.sh: could not read the tree of $commit; $outcome" >&2
  exit 1
fi
if [ -z "$commit_tree" ] || [ "$commit_tree" = "null" ]; then
  echo "green-checks-run.sh: $commit has no tree; $outcome" >&2
  exit 1
fi

if ! runs_json=$(gh run list \
  --repo "$repository" \
  --workflow ci.yml \
  --limit "$run_limit" \
  --json databaseId,headSha,event,status,conclusion,url); then
  echo "green-checks-run.sh: could not list CI runs; $outcome" >&2
  exit 1
fi
if ! runs_tsv=$(printf '%s\n' "$runs_json" | jq -r '.[] | [.databaseId, .headSha, .event, .status, (.conclusion // ""), .url] | @tsv'); then
  echo "green-checks-run.sh: could not read CI runs; $outcome" >&2
  exit 1
fi

declare -A tree_by_sha=()

while IFS=$'\t' read -r run_id head_sha run_event run_status run_conclusion run_url; do
  if [ -z "$run_id" ]; then
    continue
  fi
  if [ "$run_event" != "pull_request" ] && [ "$run_event" != "workflow_dispatch" ]; then
    continue
  fi
  if [ -z "$head_sha" ]; then
    echo "green-checks-run.sh: CI run $run_id has no head commit; $outcome" >&2
    exit 1
  fi
  if [[ ! -v tree_by_sha[$head_sha] ]]; then
    if ! head_tree=$(gh api "repos/${repository}/commits/${head_sha}" --jq .commit.tree.sha); then
      echo "green-checks-run.sh: could not read the tree of $head_sha (CI run $run_id); $outcome" >&2
      exit 1
    fi
    if [ -z "$head_tree" ] || [ "$head_tree" = "null" ]; then
      echo "green-checks-run.sh: $head_sha has no tree (CI run $run_id); $outcome" >&2
      exit 1
    fi
    tree_by_sha[$head_sha]="$head_tree"
  fi
  head_tree="${tree_by_sha[$head_sha]}"
  if [ "$head_tree" != "$commit_tree" ]; then
    continue
  fi
  if [ "$run_status" != "completed" ]; then
    echo "CI run $run_id ($run_url) is the newest pull request or manual run with the tree of $commit ($commit_tree) and its status is $run_status; $outcome" >&2
    exit 1
  fi
  if [ "$run_conclusion" != "success" ]; then
    echo "CI run $run_id ($run_url) is the newest pull request or manual run with the tree of $commit ($commit_tree) and its conclusion is $run_conclusion; $outcome" >&2
    exit 1
  fi
  echo "CI run $run_id ($run_url) is the newest pull request or manual run with the tree of $commit ($commit_tree)" >&2
  exit 0
done <<< "$runs_tsv"

echo "no pull request or manual CI run in the last $run_limit CI runs has the tree of $commit ($commit_tree); $outcome" >&2
exit 1
