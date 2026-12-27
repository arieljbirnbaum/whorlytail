#!/usr/bin/env bash
# Upload an assembled site to the existing Cloudflare Pages project.
#   deploy/site/publish.sh WRANGLER OUTPUT_DIR BRANCH COMMIT MESSAGE MODE
# MODE is production or preview. The project, the account, and the API token are
# environment variables. None is filled in here. A missing project is not created.
#
# production: BRANCH must be the project's production branch. The upload replaces
# production.
#
# preview: BRANCH must not be the project's production branch. The upload is a
# Pages preview for that branch name (for the preview custom domain), and leaves
# production unchanged.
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
case $mode in
  production|preview) ;;
  *)
    echo "publish.sh: MODE must be production or preview" >&2
    exit 2
    ;;
esac

if [ ! -d "$output" ] || [ ! -f "$output/index.html" ] || [ ! -f "$output/_redirects" ]; then
  echo "publish.sh: OUTPUT_DIR must be an assembled site" >&2
  exit 1
fi
case $mode in
  production)
    if [ ! -f "$output/app/index.html" ] || [ ! -f "$output/app/config.json" ]; then
      echo "publish.sh: OUTPUT_DIR must be an assembled production site" >&2
      exit 1
    fi
    if [ "$(cat "$output/_redirects")" != "/app /app/ 301" ]; then
      echo "publish.sh: OUTPUT_DIR is missing the /app redirect" >&2
      exit 1
    fi
    python3 "$here/require_config.py" "$output/app/config.json" ""
    ;;
  preview)
    expected_redirects=
    for app in "$output"/r/*/app; do
      [ -d "$app" ] || continue
      slug=$(basename "$(dirname "$app")")
      if [ ! -f "$app/index.html" ] || [ ! -f "$app/config.json" ]; then
        echo "publish.sh: preview OUTPUT_DIR has an incomplete r/$slug/app/" >&2
        exit 1
      fi
      python3 "$here/require_config.py" "$app/config.json" "$("$here/preview-api-path.sh" "$slug")"
      expected_redirects+="/r/$slug/app /r/$slug/app/ 301"$'\n'
    done
    if [ "$(cat "$output/_redirects")" != "${expected_redirects%$'\n'}" ] || [ -e "$output/app" ]; then
      echo "publish.sh: OUTPUT_DIR must be an assembled preview site" >&2
      exit 1
    fi
    ;;
esac

exec "$here/pages-upload.sh" "$wrangler" "$output" "$branch" "$commit" "$message" "$mode"
