#!/usr/bin/env bash
set -euo pipefail

root=$(cd "$(dirname "$0")/../.." && pwd)
classify=$root/deploy/preview/classify-server-paths.sh
placeholder=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa

must_fail() {
  local label=$1
  shift
  if "$@"; then
    echo "check-classify-server-paths.sh: $label was accepted" >&2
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
    echo "check-classify-server-paths.sh: $label: expected $expected, got $got" >&2
    exit 1
  fi
}

must_fail "the wrong number of arguments" "$classify"
must_fail "an empty EVENT" "$classify" "" "$placeholder" "$placeholder"
must_fail "a push event" "$classify" push "$placeholder" "$placeholder"

repo=$(mktemp -d)
trap 'rm -rf "$repo"' EXIT

git -C "$repo" init -q -b master
git -C "$repo" config user.name 'classify-server-paths check'
git -C "$repo" config user.email 'classify-server-paths@example.test'

mkdir -p "$repo/web" "$repo/core" "$repo/server" "$repo/deploy/server" "$repo/deploy/preview"
printf '%s\n' web >"$repo/web/main.ts"
printf '%s\n' core >"$repo/core/Main.hs"
printf '%s\n' server >"$repo/server/Main.hs"
printf '%s\n' deploy >"$repo/deploy/server/deploy.sh"
printf '%s\n' config >"$repo/deploy/preview/config.yaml"
printf '%s\n' seed >"$repo/deploy/preview/seed-fixtures.py"
printf '%s\n' cabal >"$repo/cabal.project"
printf '%s\n' package >"$repo/core/whorlytail-core.cabal"
git -C "$repo" add .
git -C "$repo" commit -q -m initial
initial=$(git -C "$repo" rev-parse HEAD)

cd "$repo"

must_print "empty pull_request diff" "server=true" \
  "$classify" pull_request "$initial" "$initial"

printf '%s\n' web2 >>web/main.ts
git add web/main.ts
git commit -q -m web-only
web_only=$(git rev-parse HEAD)
must_print "web-only" "server=false" \
  "$classify" pull_request "$initial" "$web_only"

printf '%s\n' seed2 >>deploy/preview/seed-fixtures.py
git add deploy/preview/seed-fixtures.py
git commit -q -m seed-only
seed_only=$(git rev-parse HEAD)
must_print "preview seed without server config" "server=false" \
  "$classify" pull_request "$web_only" "$seed_only"

printf '%s\n' core2 >>core/Main.hs
git add core/Main.hs
git commit -q -m core
core_change=$(git rev-parse HEAD)
must_print "core path" "server=true" \
  "$classify" pull_request "$seed_only" "$core_change"

printf '%s\n' server2 >>server/Main.hs
git add server/Main.hs
git commit -q -m server
server_change=$(git rev-parse HEAD)
must_print "server path" "server=true" \
  "$classify" pull_request "$core_change" "$server_change"

printf '%s\n' deploy2 >>deploy/server/deploy.sh
git add deploy/server/deploy.sh
git commit -q -m deploy-server
deploy_server=$(git rev-parse HEAD)
must_print "deploy/server path" "server=true" \
  "$classify" pull_request "$server_change" "$deploy_server"

printf '%s\n' config2 >>deploy/preview/config.yaml
git add deploy/preview/config.yaml
git commit -q -m preview-config
preview_config=$(git rev-parse HEAD)
must_print "preview config" "server=true" \
  "$classify" pull_request "$deploy_server" "$preview_config"

printf '%s\n' cabal2 >>cabal.project
git add cabal.project
git commit -q -m cabal-project
cabal_project=$(git rev-parse HEAD)
must_print "cabal.project" "server=true" \
  "$classify" pull_request "$preview_config" "$cabal_project"

printf '%s\n' package2 >>core/whorlytail-core.cabal
git add core/whorlytail-core.cabal
git commit -q -m cabal-file
cabal_file=$(git rev-parse HEAD)
must_print "cabal file" "server=true" \
  "$classify" pull_request "$cabal_project" "$cabal_file"

mkdir -p wire/schema
printf '%s\n' schema >wire/schema/CommandRequest.json
git add wire/schema/CommandRequest.json
git commit -q -m wire
wire_change=$(git rev-parse HEAD)
must_print "wire path" "server=true" \
  "$classify" pull_request "$cabal_file" "$wire_change"

mkdir -p deploy/server
printf '%s\n' readme >deploy/server/README.md
git add deploy/server/README.md
git commit -q -m server-readme
server_readme=$(git rev-parse HEAD)
must_print "deploy/server markdown" "server=false" \
  "$classify" pull_request "$wire_change" "$server_readme"

printf '%s\n' cabal-readme >core/README.md
git add core/README.md
git commit -q -m core-readme
core_readme=$(git rev-parse HEAD)
must_print "core README.md" "server=true" \
  "$classify" pull_request "$server_readme" "$core_readme"

preview_paths=$root/deploy/preview/classify-preview-paths.sh
must_fail "classify-preview-paths without args" "$preview_paths"

must_classify() {
  local label=$1
  local expected=$2
  local path=$3
  local before
  before=$(git rev-parse HEAD)
  mkdir -p "$(dirname "$path")"
  printf '%s\n' "$label" >>"$path"
  git add "$path"
  git commit -q -m "$label"
  must_print "$label" "$expected" "$preview_paths" "$before" HEAD
}

web_only_preview=$'preview=true\nserver=false'
server_preview=$'preview=true\nserver=true'
no_preview=$'preview=false\nserver=false'
must_classify "a web path" "$web_only_preview" web/main.ts
must_classify "a deploy path without the server" "$web_only_preview" deploy/site/publish.sh
must_classify "a server path" "$server_preview" server/Main.hs
must_classify "a core path" "$server_preview" core/Main.hs
must_classify "a wire path" "$server_preview" wire/schema/QueryRequest.json
must_classify "a workflow" "$no_preview" .github/workflows/ci.yml
must_classify "docs" "$no_preview" docs/design/notes.md
must_classify "web markdown" "$no_preview" web/README.md
must_classify "a deploy README" "$no_preview" deploy/preview/README.md
must_classify "a path that only starts like web" "$no_preview" website/index.html

echo "preview path classification ok"
