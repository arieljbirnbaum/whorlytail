#!/usr/bin/env bash
# Upload a directory to the existing Cloudflare Pages project.
#   deploy/site/pages-upload.sh WRANGLER OUTPUT_DIR BRANCH COMMIT MESSAGE MODE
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
  echo "pages-upload.sh: usage: pages-upload.sh WRANGLER OUTPUT_DIR BRANCH COMMIT MESSAGE MODE" >&2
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
  echo "pages-upload.sh: CLOUDFLARE_API_TOKEN is unset. Add it as a secret on the server environment: an API token with Account, Cloudflare Pages, Edit." >&2
  exit 2
fi
case $token in
  *[[:space:]]*|*[![:print:]]*)
    echo "pages-upload.sh: CLOUDFLARE_API_TOKEN must be a single line with no spaces" >&2
    exit 2
    ;;
esac
if [ -z "$account" ]; then
  echo "pages-upload.sh: CLOUDFLARE_ACCOUNT_ID is unset. Set it as a variable on the server environment. It is the account id, not a credential." >&2
  exit 2
fi
if [[ ! $account =~ ^[0-9a-f]{32}$ ]]; then
  echo "pages-upload.sh: CLOUDFLARE_ACCOUNT_ID must be 32 lowercase hex digits" >&2
  exit 2
fi
if [ -z "$project" ]; then
  echo "pages-upload.sh: CLOUDFLARE_PAGES_PROJECT is unset. Set it as a variable on the server environment: the Pages project name." >&2
  exit 2
fi
if [[ ! $project =~ ^[a-z0-9][a-z0-9-]*$ ]]; then
  echo "pages-upload.sh: CLOUDFLARE_PAGES_PROJECT must be the Pages project name" >&2
  exit 2
fi

here=$(cd "$(dirname "$0")" && pwd)
if [ ! -x "$wrangler" ]; then
  echo "pages-upload.sh: WRANGLER must be executable" >&2
  exit 2
fi
wrangler=$("$here/absolute.sh" "$wrangler")
if [ ! -x "$wrangler" ]; then
  echo "pages-upload.sh: WRANGLER must be executable" >&2
  exit 2
fi
case $mode in
  production|preview) ;;
  *)
    echo "pages-upload.sh: MODE must be production or preview" >&2
    exit 2
    ;;
esac

if [ ! -d "$output" ]; then
  echo "pages-upload.sh: OUTPUT_DIR must be a directory" >&2
  exit 1
fi

case $branch in
  ''|-*|*[[:space:]]*|*[![:print:]]*|*'..'*)
    echo "pages-upload.sh: BRANCH is not a branch name" >&2
    exit 2
    ;;
esac
if [[ ! $commit =~ ^[0-9a-f]{40}$ ]]; then
  echo "pages-upload.sh: COMMIT must be 40 lowercase hex digits" >&2
  exit 2
fi
case $message in
  ''|*[[:cntrl:]]*)
    echo "pages-upload.sh: MESSAGE must be a single non-empty line" >&2
    exit 2
    ;;
esac

export CLOUDFLARE_API_TOKEN="$token"
export CLOUDFLARE_ACCOUNT_ID="$account"
export CLOUDFLARE_PAGES_PROJECT="$project"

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
            sys.exit("pages-upload.sh: Cloudflare did not return the Pages project; nothing was published")
except urllib.error.HTTPError as error:
    sys.exit("pages-upload.sh: Cloudflare answered HTTP " + str(error.code) + " for the Pages project; nothing was published")
except urllib.error.URLError:
    sys.exit("pages-upload.sh: could not reach Cloudflare; nothing was published")

if not isinstance(payload, dict) or payload.get("success") is not True:
    sys.exit("pages-upload.sh: Cloudflare did not return the Pages project; nothing was published")
result = payload.get("result")
if not isinstance(result, dict) or result.get("name") != project:
    sys.exit("pages-upload.sh: Cloudflare did not return the Pages project; nothing was published")
production = result.get("production_branch")
if not isinstance(production, str) or "\n" in production or production == "":
    sys.exit("pages-upload.sh: the Pages production branch is not this branch; nothing was published")
if mode == "production":
    if production != branch:
        sys.exit("pages-upload.sh: the Pages production branch is " + production + ", not " + branch + "; nothing was published")
elif production == branch:
    sys.exit("pages-upload.sh: preview refuses the Pages production branch " + production + "; nothing was published")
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
