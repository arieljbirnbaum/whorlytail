#!/usr/bin/env bash
# Assemble a path-prefixed preview site for one ref slug.
#   deploy/site/assemble-preview.sh DIST_DIR OUTPUT_DIR SLUG
# The client lands at r/SLUG/app/. The root index links to that path. OUTPUT_DIR
# must not already exist.
set -euo pipefail

if [ "$#" -ne 3 ]; then
  echo "assemble-preview.sh: usage: assemble-preview.sh DIST_DIR OUTPUT_DIR SLUG" >&2
  exit 2
fi

dist=$1
output=$2
slug=$3
here=$(cd "$(dirname "$0")" && pwd)

if [ -z "$dist" ] || [ -z "$output" ] || [ -z "$slug" ]; then
  echo "assemble-preview.sh: usage: assemble-preview.sh DIST_DIR OUTPUT_DIR SLUG" >&2
  exit 2
fi
if [[ ! $slug =~ ^[a-z0-9]([a-z0-9-]*[a-z0-9])?$ ]] && [[ ! $slug =~ ^[a-z0-9]$ ]]; then
  echo "assemble-preview.sh: SLUG must be a lowercase DNS-ish label" >&2
  exit 2
fi
if [ ! -d "$dist" ]; then
  echo "assemble-preview.sh: DIST_DIR must be a directory" >&2
  exit 2
fi

dist_real=$(cd "$dist" && pwd)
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
  "$dist_real"|"$dist_real"/*)
    echo "assemble-preview.sh: OUTPUT_DIR must be outside the client build" >&2
    exit 2
    ;;
esac

if [ -e "$output_real" ]; then
  echo "assemble-preview.sh: $output_real already exists" >&2
  exit 1
fi
if [ ! -f "$dist_real/index.html" ] || [ ! -f "$dist_real/config.json" ]; then
  echo "assemble-preview.sh: the client build needs index.html and config.json" >&2
  exit 1
fi

links=$(find "$dist_real" -type l -print)
if [ -n "$links" ]; then
  echo "assemble-preview.sh: refusing to copy a symlink" >&2
  exit 1
fi

python3 "$here/require_config.py" "$dist_real/config.json"

app_prefix=/r/$slug/app
stage=$(mktemp -d "$output_parent_real/assemble-preview.XXXXXX")
cleanup() {
  rm -rf "$stage"
}
trap cleanup EXIT

mkdir -p "$stage/r/$slug/app"
cp -a "$dist_real"/. "$stage/r/$slug/app"/
printf '%s\n' "$app_prefix $app_prefix/ 301" > "$stage/_redirects"
cat > "$stage/index.html" <<EOF
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Whorlytail preview</title>
    <meta name="robots" content="noindex">
  </head>
  <body>
    <p>Whorlytail preview</p>
    <p><a href="$app_prefix/">Open $slug</a></p>
  </body>
</html>
EOF

same() {
  local from=$1
  local to=$2
  if ! cmp -s "$from" "$to"; then
    echo "assemble-preview.sh: $to does not match $from" >&2
    exit 1
  fi
}

same "$dist_real/index.html" "$stage/r/$slug/app/index.html"
same "$dist_real/config.json" "$stage/r/$slug/app/config.json"
python3 "$here/require_config.py" "$stage/r/$slug/app/config.json"
if [ "$(cat "$stage/_redirects")" != "$app_prefix $app_prefix/ 301" ]; then
  echo "assemble-preview.sh: the app redirect was not written" >&2
  exit 1
fi

mv "$stage" "$output_real"
trap - EXIT
