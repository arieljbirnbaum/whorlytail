#!/usr/bin/env bash
# Upload a built Storybook directory to the existing Cloudflare Pages project.
#   deploy/storybook/publish.sh WRANGLER OUTPUT_DIR BRANCH COMMIT MESSAGE
# The Storybook project name is CLOUDFLARE_STORYBOOK_PAGES_PROJECT. The account
# and the API token are the same variables the site publisher uses. A missing
# project is not created. BRANCH must be the project's production branch.
set -euo pipefail

if [ "$#" -ne 5 ]; then
  echo "publish.sh: usage: publish.sh WRANGLER OUTPUT_DIR BRANCH COMMIT MESSAGE" >&2
  exit 2
fi

wrangler=$1
output=$2
branch=$3
commit=$4
message=$5

project=${CLOUDFLARE_STORYBOOK_PAGES_PROJECT-}
if [ -z "$project" ]; then
  echo "publish.sh: CLOUDFLARE_STORYBOOK_PAGES_PROJECT is unset. Set it as a variable on the server environment: the Storybook Pages project name." >&2
  exit 2
fi
if [[ ! $project =~ ^[a-z0-9][a-z0-9-]*$ ]]; then
  echo "publish.sh: CLOUDFLARE_STORYBOOK_PAGES_PROJECT must be the Pages project name" >&2
  exit 2
fi

if [ ! -d "$output" ] || [ ! -f "$output/index.html" ] || [ ! -f "$output/iframe.html" ]; then
  echo "publish.sh: OUTPUT_DIR must be a built Storybook directory" >&2
  exit 1
fi
if [ -f "$output/app/index.html" ] || [ -f "$output/app/config.json" ] || [ -f "$output/_redirects" ]; then
  echo "publish.sh: OUTPUT_DIR is an assembled site, not a Storybook build" >&2
  exit 1
fi

here=$(cd "$(dirname "$0")" && pwd)
export CLOUDFLARE_PAGES_PROJECT="$project"
exec "$here/../site/pages-upload.sh" "$wrangler" "$output" "$branch" "$commit" "$message" production
