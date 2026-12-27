#!/usr/bin/env bash
# Assemble the preview site from the built client of each slug.
#   deploy/site/assemble-preview.sh CLIENTS_DIR OUTPUT_DIR
# CLIENTS_DIR has one directory per slug, each a built client with its config.json. The client
# of SLUG lands at r/SLUG/app/, and the root index links to every one. CLIENTS_DIR may be empty.
# OUTPUT_DIR must not already exist.
set -euo pipefail

if [ "$#" -ne 2 ] || [ -z "$1" ] || [ -z "$2" ]; then
  echo "assemble-preview.sh: usage: assemble-preview.sh CLIENTS_DIR OUTPUT_DIR" >&2
  exit 2
fi

clients=$1
output=$2
here=$(cd "$(dirname "$0")" && pwd)

if [ ! -d "$clients" ]; then
  echo "assemble-preview.sh: CLIENTS_DIR must be a directory" >&2
  exit 2
fi
clients_real=$(cd "$clients" && pwd)
output_parent=$(dirname -- "$output")
if [ ! -d "$output_parent" ]; then
  echo "assemble-preview.sh: the output parent must exist" >&2
  exit 2
fi
output_parent_real=$(cd "$output_parent" && pwd)
output_name=$(basename -- "$output")
case $output_name in
  ''|.|..)
    echo "assemble-preview.sh: OUTPUT_DIR must be a new directory" >&2
    exit 2
    ;;
esac
output_real=$output_parent_real/$output_name

case $output_real in
  "$clients_real"|"$clients_real"/*)
    echo "assemble-preview.sh: OUTPUT_DIR must be outside CLIENTS_DIR" >&2
    exit 2
    ;;
esac
if [ -e "$output_real" ]; then
  echo "assemble-preview.sh: $output_real already exists" >&2
  exit 1
fi

links=$(find "$clients_real" -type l -print)
if [ -n "$links" ]; then
  echo "assemble-preview.sh: refusing to copy a symlink" >&2
  exit 1
fi

stage=$(mktemp -d "$output_parent_real/assemble-preview.XXXXXX")
cleanup() {
  rm -rf "$stage"
}
trap cleanup EXIT

: > "$stage/_redirects"
entries=
while IFS= read -r slug; do
  client=$clients_real/$slug
  if [[ ! $slug =~ ^[a-z0-9]([a-z0-9-]*[a-z0-9])?$ ]]; then
    echo "assemble-preview.sh: $slug must be a lowercase DNS-ish label" >&2
    exit 2
  fi
  if [ ! -f "$client/index.html" ] || [ ! -f "$client/config.json" ]; then
    echo "assemble-preview.sh: the client build of $slug needs index.html and config.json" >&2
    exit 1
  fi
  if ! python3 "$here/require_config.py" "$client/config.json" "$("$here/preview-api-path.sh" "$slug")"; then
    echo "assemble-preview.sh: the config of $slug is not acceptable" >&2
    exit 1
  fi
  app_prefix=/r/$slug/app
  mkdir -p "$stage/r/$slug"
  cp -a "$client" "$stage$app_prefix"
  printf '%s\n' "$app_prefix $app_prefix/ 301" >> "$stage/_redirects"
  entries+="      <li><a href=\"$app_prefix/\">$slug</a></li>"$'\n'
done < <(find "$clients_real" -mindepth 1 -maxdepth 1 -printf '%f\n' | LC_ALL=C sort)

cat > "$stage/index.html" <<HTML
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Whorlytail previews</title>
    <meta name="robots" content="noindex">
  </head>
  <body>
    <h1>Whorlytail previews</h1>
    <ul>
${entries}    </ul>
  </body>
</html>
HTML

chmod 755 "$stage"
mv "$stage" "$output_real"
trap - EXIT
