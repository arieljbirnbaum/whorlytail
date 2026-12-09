#!/usr/bin/env bash
# download-built-server.sh REPOSITORY COMMIT DEST
#
# Copy whorlytail-server-linux-arm64 from the CI run that built COMMIT
# into DEST. That run is the push build of the default-branch commit,
# or a manual run of the same commit. Refuses when the artifact is
# missing or expired.
set -euo pipefail

if [ "$#" -ne 3 ]; then
  echo "usage: download-built-server.sh REPOSITORY COMMIT DEST" >&2
  exit 2
fi

repository=$1
commit=$2
dest=$3
artifact_name=whorlytail-server-linux-arm64
outcome="nothing was installed"
commit_run_limit=20

if [ -z "$repository" ] || [ -z "$commit" ] || [ -z "$dest" ]; then
  echo "download-built-server.sh: REPOSITORY, COMMIT, and DEST must be non-empty" >&2
  exit 2
fi

if ! runs_json=$(gh run list \
  --repo "$repository" \
  --workflow ci.yml \
  --commit "$commit" \
  --limit "$commit_run_limit" \
  --json databaseId,status,url); then
  echo "download-built-server.sh: could not list CI runs for $commit; $outcome" >&2
  exit 1
fi
if ! runs_tsv=$(printf '%s\n' "$runs_json" | jq -r '.[] | [.databaseId, .status, .url] | @tsv'); then
  echo "download-built-server.sh: could not read CI runs for $commit; $outcome" >&2
  exit 1
fi

newest_run_id=
newest_run_status=
newest_run_url=
expired_run_id=
expired_at=
expired_url=

while IFS=$'\t' read -r run_id run_status run_url; do
  if [ -z "$run_id" ]; then
    continue
  fi
  if [ -z "$newest_run_id" ]; then
    newest_run_id=$run_id
    newest_run_status=$run_status
    newest_run_url=$run_url
  fi
  if ! artifact_json=$(gh api "repos/${repository}/actions/runs/${run_id}/artifacts"); then
    echo "download-built-server.sh: could not list artifacts of CI run $run_id; $outcome" >&2
    exit 1
  fi
  if ! artifact_line=$(printf '%s\n' "$artifact_json" | jq -r --arg name "$artifact_name" '
    [ .artifacts[] | select(.name == $name) ]
    | if length == 0 then ""
      else .[0] | "\(.expired)\t\(.expires_at)"
      end
  '); then
    echo "download-built-server.sh: could not read artifacts of CI run $run_id; $outcome" >&2
    exit 1
  fi
  if [ -z "$artifact_line" ]; then
    continue
  fi
  artifact_expired=${artifact_line%%$'\t'*}
  artifact_expires_at=${artifact_line#*$'\t'}
  if [ "$artifact_expired" = "false" ]; then
    if ! gh run download "$run_id" --repo "$repository" --name "$artifact_name" --dir "$dest"; then
      echo "CI run $run_id ($run_url) for $commit has $artifact_name but the download failed; $outcome" >&2
      exit 1
    fi
    echo "downloaded $artifact_name from CI run $run_id ($run_url) for $commit" >&2
    exit 0
  fi
  if [ -z "$expired_run_id" ]; then
    expired_run_id=$run_id
    expired_at=$artifact_expires_at
    expired_url=$run_url
  fi
done <<< "$runs_tsv"

if [ -n "$expired_run_id" ]; then
  echo "CI run $expired_run_id ($expired_url) for $commit uploaded $artifact_name and it expired at $expired_at; $outcome" >&2
  exit 1
fi
if [ -z "$newest_run_id" ]; then
  echo "no CI run for $commit; $artifact_name was not built; $outcome" >&2
  exit 1
fi
if [ "$newest_run_status" != "completed" ]; then
  echo "CI run $newest_run_id ($newest_run_url) for $commit is $newest_run_status and has not uploaded $artifact_name; $outcome" >&2
  exit 1
fi
echo "CI run $newest_run_id ($newest_run_url) for $commit has no $artifact_name artifact; $outcome" >&2
exit 1
