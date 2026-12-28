#!/usr/bin/env bash
# Upload an assembled site to the existing Cloudflare Pages project.
#   deploy/site/publish.sh WRANGLER OUTPUT_DIR BRANCH COMMIT MESSAGE MODE
# MODE is production, the only one: BRANCH must be the project's production branch, and the
# upload replaces production. The project, the account, and the API token are environment
# variables. None is filled in here. A missing project is not created.
set -euo pipefail

if [ "$#" -ne 6 ]; then
  echo "publish.sh: usage: publish.sh WRANGLER OUTPUT_DIR BRANCH COMMIT MESSAGE MODE" >&2
  exit 2
fi

wrangler=$1
output=$2
branch=$3
commit=$4
message=$5
mode=$6

here=$(cd "$(dirname "$0")" && pwd)
if [ "$mode" != "production" ]; then
  echo "publish.sh: MODE must be production" >&2
  exit 2
fi

if [ ! -d "$output" ] || [ ! -f "$output/index.html" ] || [ ! -f "$output/_redirects" ]; then
  echo "publish.sh: OUTPUT_DIR must be an assembled site" >&2
  exit 1
fi
if [ ! -f "$output/app/index.html" ] || [ ! -f "$output/app/config.json" ]; then
  echo "publish.sh: OUTPUT_DIR must be an assembled production site" >&2
  exit 1
fi
if [ "$(cat "$output/_redirects")" != "/app /app/ 301" ]; then
  echo "publish.sh: OUTPUT_DIR is missing the /app redirect" >&2
  exit 1
fi
python3 "$here/require_config.py" "$output/app/config.json"

exec "$here/pages-upload.sh" "$wrangler" "$output" "$branch" "$commit" "$message" "$mode"
