#!/usr/bin/env bash
# preview-green-checks-run.sh REPOSITORY COMMIT OUTCOME
#
# COMMIT is any commit that may be published as a site preview. OUTCOME is the
# refusal clause, such as "nothing was published".
#
# The newest CI run of COMMIT itself (event pull_request or workflow_dispatch)
# must have succeeded. A push CI run does not count: on master that event skips
# the checks.
set -euo pipefail

if [ "$#" -ne 3 ]; then
  echo "usage: preview-green-checks-run.sh REPOSITORY COMMIT OUTCOME" >&2
  exit 2
fi

repository=$1
commit=$2
outcome=$3
pull_request_event=pull_request
manual_event=workflow_dispatch

if [ -z "$repository" ] || [ -z "$commit" ] || [ -z "$outcome" ]; then
  echo "preview-green-checks-run.sh: REPOSITORY, COMMIT, and OUTCOME must be non-empty" >&2
  exit 2
fi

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
    echo "preview-green-checks-run.sh: could not list ${run_event_name} CI runs for ${run_head_sha}; ${run_outcome}" >&2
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
    echo "preview-green-checks-run.sh: could not read ${run_event_name} CI runs for ${run_head_sha}; ${run_outcome}" >&2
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
  echo "preview-green-checks-run.sh: could not read $commit; $outcome" >&2
  exit 1
fi
if ! commit_sha=$(printf '%s\n' "$commit_json" | jq -r .sha); then
  echo "preview-green-checks-run.sh: could not read the sha of $commit; $outcome" >&2
  exit 1
fi
if [ -z "$commit_sha" ] || [ "$commit_sha" = "null" ]; then
  echo "preview-green-checks-run.sh: $commit has no sha; $outcome" >&2
  exit 1
fi

if ! pull_request_run=$(newest_ci_run "$repository" "$commit_sha" "$pull_request_event" "$outcome"); then
  exit 1
fi
if ! manual_run=$(newest_ci_run "$repository" "$commit_sha" "$manual_event" "$outcome"); then
  exit 1
fi
if ! newest_run=$(newer_run "$pull_request_run" "$manual_run"); then
  exit 1
fi
if [ -z "$newest_run" ]; then
  echo "$commit_sha has no pull request or manual CI run; dispatch CI on $commit_sha; $outcome" >&2
  exit 1
fi

IFS=$'\t' read -r run_id run_url run_status run_conclusion run_created_at run_event run_head_sha <<<"$newest_run"
if [ -z "$run_id" ] || [ -z "$run_url" ] || [ -z "$run_status" ] || [ -z "$run_created_at" ] || [ -z "$run_event" ] || [ -z "$run_head_sha" ]; then
  echo "preview-green-checks-run.sh: the newest CI run for $commit_sha is incomplete; $outcome" >&2
  exit 1
fi
if [ "$run_head_sha" != "$commit_sha" ]; then
  echo "CI run $run_id ($run_url) reports head $run_head_sha, not $commit_sha; $outcome" >&2
  exit 1
fi
if [ "$run_event" != "$pull_request_event" ] && [ "$run_event" != "$manual_event" ]; then
  echo "CI run $run_id ($run_url) is a $run_event run; $outcome" >&2
  exit 1
fi
if [ "$run_status" != "completed" ]; then
  echo "CI run $run_id ($run_url) is the newest pull request or manual CI run on $commit_sha and its status is $run_status; $outcome" >&2
  exit 1
fi
if [ "$run_conclusion" != "success" ]; then
  echo "CI run $run_id ($run_url) is the newest pull request or manual CI run on $commit_sha and its conclusion is $run_conclusion; $outcome" >&2
  exit 1
fi
echo "CI run $run_id ($run_url) is the newest pull request or manual CI run on $commit_sha ($run_created_at) and it succeeded" >&2
exit 0
