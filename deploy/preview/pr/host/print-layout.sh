#!/bin/bash
# Prints every name of layout.sh as YAML, and library_digest with the checksum of this checkout.
#   print-layout.sh REPOSITORY
set -euo pipefail

repository=$1
names_before=$(compgen -v)
# shellcheck source-path=SCRIPTDIR source=../layout.sh
. "$repository/deploy/preview/pr/layout.sh"

while IFS= read -r name; do
  declare -n value=$name
  if [[ ${value@a} == *a* ]]; then
    printf '%s:\n' "$name"
    printf '  - "%s"\n' "${value[@]}"
  else
    printf '%s: "%s"\n' "$name" "$value"
  fi
  unset -n value
done < <(compgen -v | grep -Fxv -e names_before -e "$names_before")
printf 'library_digest: "%s"\n' "$(library_digest "$repository" "")"
