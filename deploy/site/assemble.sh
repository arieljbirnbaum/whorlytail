#!/usr/bin/env bash
# Assemble the public site: the coming-soon page at the root, the built client at app/.
#   deploy/site/assemble.sh SITE_DIR DIST_DIR OUTPUT_DIR
# OUTPUT_DIR must not already exist. Nothing is written there until the client config
# is acceptable, so a failed run does not leave a directory to publish.
set -euo pipefail

if [ "$#" -ne 3 ]; then
  echo "assemble.sh: usage: assemble.sh SITE_DIR DIST_DIR OUTPUT_DIR" >&2
  exit 2
fi

site=$1
dist=$2
output=$3
here=$(cd "$(dirname "$0")" && pwd)

if [ -z "$site" ] || [ -z "$dist" ] || [ -z "$output" ]; then
  echo "assemble.sh: usage: assemble.sh SITE_DIR DIST_DIR OUTPUT_DIR" >&2
  exit 2
fi
if [ ! -d "$site" ] || [ ! -d "$dist" ]; then
  echo "assemble.sh: SITE_DIR and DIST_DIR must be directories" >&2
  exit 2
fi

site_real=$(cd "$site" && pwd)
dist_real=$(cd "$dist" && pwd)
if [ "$site_real" = "$dist_real" ]; then
  echo "assemble.sh: SITE_DIR and DIST_DIR must be different directories" >&2
  exit 2
fi
case $dist_real in
  "$site_real"/*)
    echo "assemble.sh: DIST_DIR must not be inside SITE_DIR" >&2
    exit 2
    ;;
esac
case $site_real in
  "$dist_real"/*)
    echo "assemble.sh: SITE_DIR must not be inside DIST_DIR" >&2
    exit 2
    ;;
esac
output_parent=$(dirname -- "$output")
if [ ! -d "$output_parent" ]; then
  echo "assemble.sh: the output parent must exist" >&2
  exit 2
fi
output_parent_real=$(cd "$output_parent" && pwd)
output_name=$(basename -- "$output")
case $output_name in
  ''|.|..)
    echo "assemble.sh: OUTPUT_DIR must be a new directory" >&2
    exit 2
    ;;
esac
output_real=$output_parent_real/$output_name

case $output_real in
  "$site_real"|"$site_real"/*|"$dist_real"|"$dist_real"/*)
    echo "assemble.sh: OUTPUT_DIR must be outside the site and the client build" >&2
    exit 2
    ;;
esac

if [ -e "$output_real" ]; then
  echo "assemble.sh: $output_real already exists" >&2
  exit 1
fi
if [ -e "$site_real/app" ]; then
  echo "assemble.sh: $site_real/app is in the way of the client" >&2
  exit 1
fi
if [ -e "$site_real/_redirects" ]; then
  echo "assemble.sh: $site_real/_redirects is in the way of the /app redirect" >&2
  exit 1
fi
if [ ! -f "$site_real/index.html" ] || [ ! -f "$dist_real/index.html" ] || [ ! -f "$dist_real/config.json" ]; then
  echo "assemble.sh: the site and the client build each need index.html, and the build needs config.json" >&2
  exit 1
fi

links=$(find "$site_real" "$dist_real" -type l -print)
if [ -n "$links" ]; then
  echo "assemble.sh: refusing to copy a symlink" >&2
  exit 1
fi

python3 "$here/require_config.py" "$dist_real/config.json" ""

stage=$(mktemp -d "$output_parent_real/assemble.XXXXXX")
cleanup() {
  rm -rf "$stage"
}
trap cleanup EXIT

cp -a "$site_real"/. "$stage"/
mkdir "$stage/app"
cp -a "$dist_real"/. "$stage/app"/
printf '%s\n' '/app /app/ 301' > "$stage/_redirects"

same() {
  local from=$1
  local to=$2
  if ! cmp -s "$from" "$to"; then
    echo "assemble.sh: $to does not match $from" >&2
    exit 1
  fi
}

same "$site_real/index.html" "$stage/index.html"
same "$dist_real/index.html" "$stage/app/index.html"
same "$dist_real/config.json" "$stage/app/config.json"
python3 "$here/require_config.py" "$stage/app/config.json" ""
if [ "$(cat "$stage/_redirects")" != "/app /app/ 301" ]; then
  echo "assemble.sh: the /app redirect was not written" >&2
  exit 1
fi

mv "$stage" "$output_real"
trap - EXIT
