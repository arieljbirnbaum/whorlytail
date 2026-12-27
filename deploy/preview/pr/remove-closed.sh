#!/usr/bin/env bash
# Remove the preview instance and stored site of every pull request that is no longer open.
#   deploy/preview/pr/remove-closed.sh REPOSITORY
# The teardown workflow does not run for a pull request that closes with merge conflicts, so
# each preview run also calls this. Uses gh, and SSH_* from the environment.
set -euo pipefail

if [ "$#" -ne 1 ] || [ -z "$1" ]; then
  echo "usage: remove-closed.sh REPOSITORY" >&2
  exit 2
fi

repository=$1
here=$(cd "$(dirname "$0")" && pwd)
run_on_host=$here/run-on-host.sh

instances=$("$run_on_host" list)
for pr_number in $instances; do
  state=$(gh api "repos/$repository/pulls/$pr_number" --jq .state)
  case $state in
    open) ;;
    closed) "$run_on_host" remove "$pr_number" ;;
    *)
      echo "remove-closed.sh: pull request $pr_number has state '$state'" >&2
      exit 1
      ;;
  esac
done
