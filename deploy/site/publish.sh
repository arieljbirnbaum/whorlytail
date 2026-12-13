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

token=${CLOUDFLARE_API_TOKEN-}
account=${CLOUDFLARE_ACCOUNT_ID-}
project=${CLOUDFLARE_PAGES_PROJECT-}

if [ -z "$token" ]; then
  echo "publish.sh: CLOUDFLARE_API_TOKEN is unset. Add it as a secret on the server environment: an API token with Account, Cloudflare Pages, Edit." >&2
  exit 2
fi
case $token in
  *[[:space:]]*|*[![:print:]]*)
    echo "publish.sh: CLOUDFLARE_API_TOKEN must be a single line with no spaces" >&2
    exit 2
    ;;
esac
if [ -z "$account" ]; then
  echo "publish.sh: CLOUDFLARE_ACCOUNT_ID is unset. Set it as a variable on the server environment. It is the account id, not a credential." >&2
  exit 2
fi
if [[ ! $account =~ ^[0-9a-f]{32}$ ]]; then
  echo "publish.sh: CLOUDFLARE_ACCOUNT_ID must be 32 lowercase hex digits" >&2
  exit 2
fi
if [ -z "$project" ]; then
  echo "publish.sh: CLOUDFLARE_PAGES_PROJECT is unset. Set it as a variable on the server environment: the Pages project name." >&2
  exit 2
fi
if [[ ! $project =~ ^[a-z0-9][a-z0-9-]*$ ]]; then
  echo "publish.sh: CLOUDFLARE_PAGES_PROJECT must be the Pages project name" >&2
  exit 2
fi

here=$(cd "$(dirname "$0")" && pwd)
if [ ! -x "$wrangler" ]; then
  echo "publish.sh: WRANGLER must be executable" >&2
  exit 2
fi
wrangler=$("$here/absolute.sh" "$wrangler")
if [ ! -x "$wrangler" ]; then
  echo "publish.sh: WRANGLER must be executable" >&2
  exit 2
fi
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

case $branch in
  ''|-*|*[[:space:]]*|*[![:print:]]*|*'..'*)
    echo "publish.sh: BRANCH is not a branch name" >&2
    exit 2
    ;;
esac
if [[ ! $commit =~ ^[0-9a-f]{40}$ ]]; then
  echo "publish.sh: COMMIT must be 40 lowercase hex digits" >&2
  exit 2
fi
case $message in
  ''|*[[:cntrl:]]*)
    echo "publish.sh: MESSAGE must be a single non-empty line" >&2
    exit 2
    ;;
esac

export CLOUDFLARE_API_TOKEN="$token"
export CLOUDFLARE_ACCOUNT_ID="$account"

python3 - "$branch" "$mode" <<'PY'
import json
import os
import sys
import urllib.error
import urllib.request

account = os.environ["CLOUDFLARE_ACCOUNT_ID"]
project = os.environ["CLOUDFLARE_PAGES_PROJECT"]
token = os.environ["CLOUDFLARE_API_TOKEN"]
branch = sys.argv[1]
mode = sys.argv[2]

class RefuseRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise urllib.error.HTTPError(req.full_url, code, msg, headers, fp)

opener = urllib.request.build_opener(RefuseRedirect)
url = "https://api.cloudflare.com/client/v4/accounts/" + account + "/pages/projects/" + project
request = urllib.request.Request(url, headers={"Authorization": "Bearer " + token}, method="GET")
try:
    with opener.open(request, timeout=30) as response:
        try:
            payload = json.load(response)
        except json.JSONDecodeError:
            sys.exit("publish.sh: Cloudflare did not return the Pages project; nothing was published")
except urllib.error.HTTPError as error:
    sys.exit("publish.sh: Cloudflare answered HTTP " + str(error.code) + " for the Pages project; nothing was published")
except urllib.error.URLError:
    sys.exit("publish.sh: could not reach Cloudflare; nothing was published")

if not isinstance(payload, dict) or payload.get("success") is not True:
    sys.exit("publish.sh: Cloudflare did not return the Pages project; nothing was published")
result = payload.get("result")
if not isinstance(result, dict) or result.get("name") != project:
    sys.exit("publish.sh: Cloudflare did not return the Pages project; nothing was published")
production = result.get("production_branch")
if not isinstance(production, str) or "\n" in production or production == "":
    sys.exit("publish.sh: the Pages production branch is not this branch; nothing was published")
if mode == "production":
    if production != branch:
        sys.exit("publish.sh: the Pages production branch is " + production + ", not " + branch + "; nothing was published")
elif production == branch:
    sys.exit("publish.sh: preview refuses the Pages production branch " + production + "; nothing was published")
PY

output_real=$(cd "$output" && pwd)
(
  cd "$output_real"
  CI=true "$wrangler" pages deploy . \
    --project-name="$project" \
    --branch="$branch" \
    --commit-hash="$commit" \
    --commit-message="$message" \
    --commit-dirty=false
)
