#!/usr/bin/env bash
set -euo pipefail

root=$(cd "$(dirname "$0")/../.." && pwd)
classify=$root/.github/scripts/classify-changes.sh
zeros=0000000000000000000000000000000000000000
placeholder=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa

must_fail() {
  local label=$1
  shift
  if "$@"; then
    echo "check-classify-changes.sh: $label was accepted" >&2
    exit 1
  fi
}

must_print() {
  local label=$1
  local expected=$2
  shift 2
  local got
  got=$("$@")
  if [ "$got" != "$expected" ]; then
    echo "check-classify-changes.sh: $label: expected $expected, got $got" >&2
    exit 1
  fi
}

must_fail "the wrong number of arguments" "$classify"
must_fail "an empty EVENT" "$classify" "" "$placeholder" "$placeholder"

repo=$(mktemp -d)
trap 'rm -rf "$repo"' EXIT

git -C "$repo" init -q -b master
git -C "$repo" config user.name 'classify-changes check'
git -C "$repo" config user.email 'classify-changes@example.test'

mkdir -p "$repo/docs" "$repo/core" "$repo/.github/workflows" "$repo/.cursor"
printf '%s\n' root >"$repo/README.md"
printf '%s\n' license >"$repo/LICENSE"
printf '%s\n' design >"$repo/docs/note.md"
printf '%s\n' hs >"$repo/core/Main.hs"
printf '%s\n' cabal >"$repo/core/README.md"
printf '%s\n' log >"$repo/core/CHANGELOG.md"
printf '%s\n' workflow >"$repo/.github/workflows/ci.yml"
git -C "$repo" add .
git -C "$repo" commit -q -m initial
initial=$(git -C "$repo" rev-parse HEAD)

cd "$repo"

must_print "push always code" "code=true" \
  "$classify" push "$initial" "$initial"
must_print "workflow_dispatch always code" "code=true" \
  "$classify" workflow_dispatch "$initial" "$initial"
must_print "empty pull_request diff" "code=true" \
  "$classify" pull_request "$initial" "$initial"
must_print "all-zero BASE" "code=true" \
  "$classify" pull_request "$zeros" "$initial"
must_print "unknown BASE" "code=true" \
  "$classify" pull_request "$placeholder" "$initial"

printf '%s\n' more >>docs/note.md
git add docs/note.md
git commit -q -m docs-only
docs_only=$(git rev-parse HEAD)
must_print "docs-only" "code=false" \
  "$classify" pull_request "$initial" "$docs_only"

printf '%s\n' root2 >>README.md
printf '%s\n' license2 >>LICENSE
mkdir -p .vscode
printf '%s\n' '{}' >.vscode/settings.json
printf '%s\n' rule >.cursor/rules.mdc
git add README.md LICENSE .vscode .cursor
git commit -q -m non-code-set
non_code=$(git rev-parse HEAD)
must_print "top-level markdown and editor paths" "code=false" \
  "$classify" pull_request "$docs_only" "$non_code"

printf '%s\n' hs2 >>core/Main.hs
printf '%s\n' moredocs >>docs/note.md
git add core/Main.hs docs/note.md
git commit -q -m mixed
mixed=$(git rev-parse HEAD)
must_print "mixed code and docs" "code=true" \
  "$classify" pull_request "$non_code" "$mixed"

printf '%s\n' cabal2 >>core/README.md
git add core/README.md
git commit -q -m core-readme
core_readme=$(git rev-parse HEAD)
must_print "core README.md" "code=true" \
  "$classify" pull_request "$mixed" "$core_readme"

printf '%s\n' log2 >>core/CHANGELOG.md
git add core/CHANGELOG.md
git commit -q -m core-changelog
core_changelog=$(git rev-parse HEAD)
must_print "core CHANGELOG.md" "code=true" \
  "$classify" pull_request "$core_readme" "$core_changelog"

printf '%s\n' workflow2 >>.github/workflows/ci.yml
git add .github/workflows/ci.yml
git commit -q -m github-path
github_path=$(git rev-parse HEAD)
must_print ".github path" "code=true" \
  "$classify" pull_request "$core_changelog" "$github_path"

git mv core/Main.hs docs/moved.md
git commit -q -m rename-code-to-docs
renamed=$(git rev-parse HEAD)
must_print "rename from code to docs" "code=true" \
  "$classify" pull_request "$github_path" "$renamed"

mkdir -p "docs/spaced"
printf '%s\n' space >"docs/spaced/a file.md"
git add "docs/spaced/a file.md"
git commit -q -m spaced-name
spaced=$(git rev-parse HEAD)
must_print "docs path with a space" "code=false" \
  "$classify" pull_request "$renamed" "$spaced"

mkdir -p web
printf '%s\n' web >web/README.md
git add web/README.md
git commit -q -m nested-readme
nested_readme=$(git rev-parse HEAD)
must_print "nested README.md" "code=false" \
  "$classify" pull_request "$spaced" "$nested_readme"
