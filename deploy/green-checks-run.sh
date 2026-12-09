#!/usr/bin/env bash
# green-checks-run.sh REPOSITORY COMMIT OUTCOME
#
# COMMIT is a commit on master. OUTCOME is the refusal clause, such as
# "nothing was installed".
#
# The pull request that introduced COMMIT is
# GET /repos/REPOSITORY/commits/COMMIT/pulls, keeping merged pull requests
# whose base is master. The newest CI run of that pull request's head
# (event pull_request or workflow_dispatch) must have succeeded, and that
# head's tree must equal COMMIT's tree.
#
# When no such pull request is associated, the newest workflow_dispatch CI
# run of COMMIT itself must have succeeded. Otherwise the refusal says to
# dispatch CI on COMMIT.
set -euo pipefail

if [ "$#" -ne 3 ]; then
  echo "usage: green-checks-run.sh REPOSITORY COMMIT OUTCOME" >&2
  exit 2
fi

repository=$1
commit=$2
outcome=$3
master_branch=master
pull_request_event=pull_request
manual_event=workflow_dispatch

if [ -z "$repository" ] || [ -z "$commit" ] || [ -z "$outcome" ]; then
  echo "green-checks-run.sh: REPOSITORY, COMMIT, and OUTCOME must be non-empty" >&2
  exit 2
fi

# The workflow-runs API returns newest created_at first, so the first run
# for a head sha and event is the newest of that event.
newest_ci_run() {
  if [ "$#" -ne 4 ]; then
    echo "newest_ci_run: REPOSITORY HEAD_SHA EVENT OUTCOME" >&2
    return 2
  fi
  local run_repository=$1
  local run_head_sha=$2
  local run_event_name=$3
  local run_outcome=$4
  local runs_json
  local run_line
  if ! runs_json=$(gh api "repos/${run_repository}/actions/workflows/ci.yml/runs?head_sha=${run_head_sha}&event=${run_event_name}&per_page=1"); then
    echo "green-checks-run.sh: could not list ${run_event_name} CI runs for ${run_head_sha}; ${run_outcome}" >&2
    return 1
  fi
  if ! run_line=$(printf '%s\n' "$runs_json" | jq -r '
    .workflow_runs
    | if length == 0 then empty
      else .[0]
      | [
          (.id | tostring),
          .html_url,
          .status,
          (if .conclusion == null then "" else .conclusion end),
          .created_at,
          .event,
          .head_sha
        ]
      | @tsv
      end
  '); then
    echo "green-checks-run.sh: could not read ${run_event_name} CI runs for ${run_head_sha}; ${run_outcome}" >&2
    return 1
  fi
  if [ -n "$run_line" ]; then
    printf '%s\n' "$run_line"
  fi
}

newer_run() {
  if [ "$#" -ne 2 ]; then
    echo "newer_run: LEFT RIGHT" >&2
    return 2
  fi
  local left=$1
  local right=$2
  local left_created
  local right_created
  local left_id
  local right_id
  if [ -z "$left" ]; then
    printf '%s\n' "$right"
    return 0
  fi
  if [ -z "$right" ]; then
    printf '%s\n' "$left"
    return 0
  fi
  left_created=$(printf '%s\n' "$left" | cut -f5)
  right_created=$(printf '%s\n' "$right" | cut -f5)
  left_id=$(printf '%s\n' "$left" | cut -f1)
  right_id=$(printf '%s\n' "$right" | cut -f1)
  if [ "$left_created" != "$right_created" ]; then
    if [[ "$left_created" > "$right_created" ]]; then
      printf '%s\n' "$left"
    else
      printf '%s\n' "$right"
    fi
    return 0
  fi
  if [ "$left_id" -ge "$right_id" ]; then
    printf '%s\n' "$left"
  else
    printf '%s\n' "$right"
  fi
}

if ! commit_json=$(gh api "repos/${repository}/commits/${commit}"); then
  echo "green-checks-run.sh: could not read $commit; $outcome" >&2
  exit 1
fi
if ! commit_sha=$(printf '%s\n' "$commit_json" | jq -r .sha); then
  echo "green-checks-run.sh: could not read the sha of $commit; $outcome" >&2
  exit 1
fi
if ! commit_tree=$(printf '%s\n' "$commit_json" | jq -r .commit.tree.sha); then
  echo "green-checks-run.sh: could not read the tree of $commit; $outcome" >&2
  exit 1
fi
if [ -z "$commit_sha" ] || [ "$commit_sha" = "null" ]; then
  echo "green-checks-run.sh: $commit has no sha; $outcome" >&2
  exit 1
fi
if [ -z "$commit_tree" ] || [ "$commit_tree" = "null" ]; then
  echo "green-checks-run.sh: $commit has no tree; $outcome" >&2
  exit 1
fi

if ! pulls_json=$(gh api --paginate --slurp "repos/${repository}/commits/${commit_sha}/pulls"); then
  echo "green-checks-run.sh: could not list pull requests for $commit_sha; $outcome" >&2
  exit 1
fi
if ! merged_pr_lines=$(printf '%s\n' "$pulls_json" | jq -r --arg master "$master_branch" '
  add
  | map(select(.merged_at != null and .base.ref == $master))
  | .[]
  | [(.number | tostring), .head.sha]
  | @tsv
'); then
  echo "green-checks-run.sh: could not read pull requests for $commit_sha; $outcome" >&2
  exit 1
fi

if [ -z "$merged_pr_lines" ]; then
  merged_pr_count=0
else
  merged_pr_count=$(printf '%s\n' "$merged_pr_lines" | awk 'END { print NR }')
fi

if [ "$merged_pr_count" -gt 1 ]; then
  echo "more than one merged pull request into $master_branch is associated with $commit_sha; $outcome" >&2
  printf '%s\n' "$merged_pr_lines" >&2
  exit 1
fi

if [ "$merged_pr_count" -eq 1 ]; then
  IFS=$'\t' read -r pr_number pr_head_sha <<<"$merged_pr_lines"
  if [ -z "$pr_number" ] || [ -z "$pr_head_sha" ] || [ "$pr_head_sha" = "null" ]; then
    echo "green-checks-run.sh: the merged pull request for $commit_sha has no head commit; $outcome" >&2
    exit 1
  fi

  if ! pull_request_run=$(newest_ci_run "$repository" "$pr_head_sha" "$pull_request_event" "$outcome"); then
    exit 1
  fi
  if ! manual_run=$(newest_ci_run "$repository" "$pr_head_sha" "$manual_event" "$outcome"); then
    exit 1
  fi
  if ! newest_run=$(newer_run "$pull_request_run" "$manual_run"); then
    exit 1
  fi
  if [ -z "$newest_run" ]; then
    echo "pull request #$pr_number head $pr_head_sha has no pull request or manual CI run; $outcome" >&2
    exit 1
  fi

  IFS=$'\t' read -r run_id run_url run_status run_conclusion run_created_at run_event run_head_sha <<<"$newest_run"
  if [ -z "$run_id" ] || [ -z "$run_url" ] || [ -z "$run_status" ] || [ -z "$run_created_at" ] || [ -z "$run_event" ] || [ -z "$run_head_sha" ]; then
    echo "green-checks-run.sh: the newest CI run for pull request #$pr_number head $pr_head_sha is incomplete; $outcome" >&2
    exit 1
  fi
  if [ "$run_head_sha" != "$pr_head_sha" ]; then
    echo "CI run $run_id ($run_url) reports head $run_head_sha, not pull request #$pr_number head $pr_head_sha; $outcome" >&2
    exit 1
  fi
  if [ "$run_event" != "$pull_request_event" ] && [ "$run_event" != "$manual_event" ]; then
    echo "CI run $run_id ($run_url) is a $run_event run; $outcome" >&2
    exit 1
  fi
  if [ "$run_status" != "completed" ]; then
    echo "CI run $run_id ($run_url) is the newest pull request or manual CI run on pull request #$pr_number head $pr_head_sha and its status is $run_status; $outcome" >&2
    exit 1
  fi
  if [ "$run_conclusion" != "success" ]; then
    echo "CI run $run_id ($run_url) is the newest pull request or manual CI run on pull request #$pr_number head $pr_head_sha and its conclusion is $run_conclusion; $outcome" >&2
    exit 1
  fi

  if ! head_tree=$(gh api "repos/${repository}/commits/${pr_head_sha}" --jq .commit.tree.sha); then
    echo "green-checks-run.sh: could not read the tree of $pr_head_sha; $outcome" >&2
    exit 1
  fi
  if [ -z "$head_tree" ] || [ "$head_tree" = "null" ]; then
    echo "green-checks-run.sh: $pr_head_sha has no tree; $outcome" >&2
    exit 1
  fi
  if [ "$head_tree" != "$commit_tree" ]; then
    echo "pull request #$pr_number head $pr_head_sha has tree $head_tree, which is not the tree $commit_tree of $commit_sha; $outcome" >&2
    exit 1
  fi
  echo "CI run $run_id ($run_url) is the newest pull request or manual CI run on pull request #$pr_number head $pr_head_sha ($run_created_at), it succeeded, and that head's tree $head_tree is the tree of $commit_sha" >&2
  exit 0
fi

if ! manual_run=$(newest_ci_run "$repository" "$commit_sha" "$manual_event" "$outcome"); then
  exit 1
fi
if [ -z "$manual_run" ]; then
  echo "no merged pull request into $master_branch is associated with $commit_sha, and that commit has no manual CI run; dispatch CI on $commit_sha; $outcome" >&2
  exit 1
fi

IFS=$'\t' read -r run_id run_url run_status run_conclusion run_created_at run_event run_head_sha <<<"$manual_run"
if [ -z "$run_id" ] || [ -z "$run_url" ] || [ -z "$run_status" ] || [ -z "$run_created_at" ] || [ -z "$run_event" ] || [ -z "$run_head_sha" ]; then
  echo "green-checks-run.sh: the newest manual CI run for $commit_sha is incomplete; $outcome" >&2
  exit 1
fi
if [ "$run_head_sha" != "$commit_sha" ]; then
  echo "CI run $run_id ($run_url) reports head $run_head_sha, not $commit_sha; $outcome" >&2
  exit 1
fi
if [ "$run_event" != "$manual_event" ]; then
  echo "CI run $run_id ($run_url) is a $run_event run; dispatch CI on $commit_sha; $outcome" >&2
  exit 1
fi
if [ "$run_status" != "completed" ]; then
  echo "no merged pull request into $master_branch is associated with $commit_sha; CI run $run_id ($run_url) is the newest manual CI run on $commit_sha and its status is $run_status; dispatch CI on $commit_sha; $outcome" >&2
  exit 1
fi
if [ "$run_conclusion" != "success" ]; then
  echo "no merged pull request into $master_branch is associated with $commit_sha; CI run $run_id ($run_url) is the newest manual CI run on $commit_sha and its conclusion is $run_conclusion; dispatch CI on $commit_sha; $outcome" >&2
  exit 1
fi
echo "no merged pull request into $master_branch is associated with $commit_sha; CI run $run_id ($run_url) is the newest manual CI run on $commit_sha ($run_created_at) and it succeeded" >&2
exit 0
