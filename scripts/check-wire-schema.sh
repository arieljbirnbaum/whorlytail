#!/usr/bin/env bash
# Regenerates sealed wire JSON Schemas and fails when the golden tree drifts.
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

echo "wire/schema matches exe:whorlytail-wire-schema"
