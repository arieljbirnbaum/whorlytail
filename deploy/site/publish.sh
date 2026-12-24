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
    python3 "$here/require_config.py" "$output/app/config.json"
    ;;
  preview)
    python3 - "$output" <<'PY'
import pathlib
import sys

root = pathlib.Path(sys.argv[1])
redirects = (root / "_redirects").read_text(encoding="utf-8").rstrip("\n")
r_dir = root / "r"
if not r_dir.is_dir():
    sys.exit("publish.sh: preview OUTPUT_DIR needs r/<slug>/app/")
slugs = sorted(path.name for path in r_dir.iterdir() if path.is_dir())
if len(slugs) != 1:
    sys.exit("publish.sh: preview OUTPUT_DIR must contain exactly one slug under r/")
slug = slugs[0]
app = r_dir / slug / "app"
if not (app / "index.html").is_file() or not (app / "config.json").is_file():
    sys.exit("publish.sh: preview OUTPUT_DIR is missing r/" + slug + "/app/")
expected = "/r/" + slug + "/app /r/" + slug + "/app/ 301"
if redirects != expected:
    sys.exit("publish.sh: preview OUTPUT_DIR is missing the /r/" + slug + "/app redirect")
PY
    preview_config=$(find "$output/r" -mindepth 3 -maxdepth 3 -path '*/app/config.json' -type f | head -n 1)
    python3 "$here/require_config.py" "$preview_config"
    ;;
esac

exec "$here/pages-upload.sh" "$wrangler" "$output" "$branch" "$commit" "$message" "$mode"
