#!/usr/bin/env bash
# check-glibc.sh OBJDUMP BINARY CEILING
# Exit 0 when every GLIBC symbol version in BINARY is at most CEILING.
set -euo pipefail

if [ "$#" -ne 3 ]; then
  echo "usage: check-glibc.sh OBJDUMP BINARY CEILING" >&2
  exit 2
fi

objdump=$1
binary=$2
ceiling=$3

if [[ ! $ceiling =~ ^[0-9]+([.][0-9]+)*$ ]]; then
  echo "check-glibc.sh: the ceiling must be a glibc version" >&2
  exit 2
fi

dump=$("$objdump" -T "$binary")
versions=$(printf '%s\n' "$dump" | grep -o 'GLIBC_[0-9.]*' || true)
needed=$(printf '%s\n' "$versions" | sed 's/GLIBC_//' | sort -uV | tail -n 1)
if [ -z "$needed" ]; then
  echo "check-glibc.sh: $binary has no GLIBC symbol versions" >&2
  exit 1
fi

echo "highest glibc symbol version: $needed (ceiling $ceiling)"
highest=$(printf '%s\n%s\n' "$needed" "$ceiling" | sort -V | tail -n 1)
if [ "$highest" != "$ceiling" ]; then
  echo "check-glibc.sh: $binary needs glibc $needed, above the ceiling $ceiling" >&2
  exit 1
fi
