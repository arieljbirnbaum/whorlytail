#!/usr/bin/env bash
# Upload the preview site with the stored client of every open pull request.
#   deploy/preview/pr/publish-sites.sh WRANGLER BRANCH COMMIT MESSAGE EXTRA_CLIENTS_DIR
# An upload replaces the whole site, so each one carries every stored client. EXTRA_CLIENTS_DIR
# has one more built client per directory, or is empty; those are not stored.
# Two pull requests may publish at once. When the stored clients changed during the upload, it
# uploads again, so the last upload always has all of them. Uses SSH_* and CLOUDFLARE_*.
set -euo pipefail

if [ "$#" -ne 5 ]; then
  echo "usage: publish-sites.sh WRANGLER BRANCH COMMIT MESSAGE EXTRA_CLIENTS_DIR" >&2
  exit 2
fi

wrangler=$1
branch=$2
commit=$3
message=$4
extra_clients=$5
here=$(cd "$(dirname "$0")" && pwd)
run_on_host=$here/run-on-host.sh
upload_attempts=5

if [ ! -d "$extra_clients" ]; then
  echo "publish-sites.sh: EXTRA_CLIENTS_DIR must be a directory" >&2
  exit 2
fi

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

for attempt in $(seq 1 "$upload_attempts"); do
  round=$work/$attempt
  mkdir -p "$round/stored" "$round/clients"
  "$run_on_host" collect-sites >"$round/stored.tar"
  tar -C "$round/stored" -xf "$round/stored.tar"
  : >"$round/uploaded"
  for archive in "$round/stored"/pr-*.tar.gz; do
    [ -e "$archive" ] || continue
    slug=$(basename "$archive" .tar.gz)
    mkdir "$round/clients/$slug"
    tar -C "$round/clients/$slug" -xzf "$archive"
    (cd "$round/stored" && sha256sum "$slug.tar.gz") >>"$round/uploaded"
  done
  cp -R "$extra_clients"/. "$round/clients"/

  "$here/../../site/assemble-preview.sh" "$round/clients" "$round/site"
  "$here/../../site/publish.sh" "$wrangler" "$round/site" "$branch" "$commit" "$message" preview

  "$run_on_host" list-sites >"$round/current"
  if [ "$(sort "$round/uploaded")" = "$(sort "$round/current")" ]; then
    echo "published: $(find "$round/clients" -mindepth 1 -maxdepth 1 -type d -printf '%f ')"
    exit 0
  fi
  echo "another pull request changed the preview site during this upload; uploading again"
done

echo "publish-sites.sh: the stored clients changed during each of $upload_attempts uploads" >&2
exit 1
