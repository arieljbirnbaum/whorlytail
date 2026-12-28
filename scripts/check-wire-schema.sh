#!/usr/bin/env bash
# Regenerates the sealed wire JSON Schemas and the account rules, and fails when either drifts.
set -euo pipefail

root=$(cd "$(dirname "$0")/.." && pwd)
golden=$root/wire/schema
tmpdir=$(mktemp -d)
trap 'rm -rf "$tmpdir"' EXIT

cd "$root"
schema_bin=$(cabal list-bin exe:whorlytail-wire-schema)
"$schema_bin" "$tmpdir/got"

if ! diff -ru "$golden" "$tmpdir/got"; then
  echo "wire/schema is out of date. Run: cabal run whorlytail-wire-schema -- wire/schema" >&2
  exit 1
fi

"$schema_bin" --account-rules "$tmpdir/account-rules.json"
if ! diff -u "$root/wire/account-rules.json" "$tmpdir/account-rules.json"; then
  echo "wire/account-rules.json is out of date. Run: cabal run whorlytail-wire-schema -- --account-rules wire/account-rules.json" >&2
  exit 1
fi

echo "wire/schema and wire/account-rules.json match exe:whorlytail-wire-schema"
