#!/usr/bin/env bash
set -euo pipefail

root=$(cd "$(dirname "$0")/../.." && pwd)
cd "$root"

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

# A mistaken publish must not reach Cloudflare from this check.
export https_proxy=http://127.0.0.1:9
export http_proxy=http://127.0.0.1:9

must_fail() {
  local label=$1
  shift
  if "$@"; then
    echo "check.sh: $label was accepted" >&2
    exit 1
  fi
}

empty_config=$work/empty-config.json
printf '%s\n' '{"apiOrigin":"","serverName":""}' > "$empty_config"

if [ -f web/public/config.json ]; then
  python3 -c 'import json,sys; data=json.load(open(sys.argv[1],encoding="utf-8")); assert data=={"apiOrigin":"","serverName":""}' web/public/config.json
  must_fail "the committed config" python3 deploy/site/require_config.py web/public/config.json
  empty_config=web/public/config.json
else
  python3 -c 'import json,sys; data=json.load(open(sys.argv[1],encoding="utf-8")); assert data=={"apiOrigin":"","serverName":""}' "$empty_config"
  must_fail "the committed config" python3 deploy/site/require_config.py "$empty_config"
fi

cfg=$work/written.json
if [ -x web/write-config.sh ]; then
  WHORLYTAIL_API_ORIGIN=https://api.example WHORLYTAIL_SERVER_NAME=whorlytail.test \
    web/write-config.sh "$cfg"
  python3 deploy/site/require_config.py "$cfg"

  ported=$work/ported.json
  WHORLYTAIL_API_ORIGIN=https://api.example:8443 WHORLYTAIL_SERVER_NAME=whorlytail.test \
    web/write-config.sh "$ported"
  python3 deploy/site/require_config.py "$ported"

  must_fail "an API origin with a path" \
    env WHORLYTAIL_API_ORIGIN=https://api.example/rpc WHORLYTAIL_SERVER_NAME=whorlytail.test \
    web/write-config.sh "$work/path.json"
  must_fail "an uppercase API host" \
    env WHORLYTAIL_API_ORIGIN=https://API.example WHORLYTAIL_SERVER_NAME=whorlytail.test \
    web/write-config.sh "$work/upper.json"
else
  printf '%s\n' '{"apiOrigin":"https://api.example","serverName":"whorlytail.test"}' > "$cfg"
  python3 deploy/site/require_config.py "$cfg"
fi

site=$work/site
dist=$work/dist
mkdir -p "$site/brand" "$dist/assets"
printf '%s\n' '<p>Coming soon.</p>' > "$site/index.html"
printf '%s\n' 'body{}' > "$site/style.css"
printf '%s\n' 'mark' > "$site/brand/mark.svg"
printf '%s\n' '<script src="/app/assets/index.js"></script>' > "$dist/index.html"
printf '%s\n' 'console.log(1)' > "$dist/assets/index.js"
cp "$cfg" "$dist/config.json"

out=$work/out
deploy/site/assemble.sh "$site" "$dist" "$out"
cmp -s "$site/index.html" "$out/index.html"
cmp -s "$dist/index.html" "$out/app/index.html"
cmp -s "$dist/config.json" "$out/app/config.json"
cmp -s "$site/style.css" "$out/style.css"
cmp -s "$site/brand/mark.svg" "$out/brand/mark.svg"
cmp -s "$dist/assets/index.js" "$out/app/assets/index.js"
test ! -e "$out/config.json"
printf '%s\n' '/app /app/ 301' > "$work/redirects"
cmp -s "$work/redirects" "$out/_redirects"

empty=$work/empty-dist
mkdir "$empty"
cp "$dist/index.html" "$empty/index.html"
cp "$empty_config" "$empty/config.json"
must_fail "an empty config" deploy/site/assemble.sh "$site" "$empty" "$work/empty-out"
test ! -e "$work/empty-out"

mkdir "$site/app"
must_fail "a site app directory" deploy/site/assemble.sh "$site" "$dist" "$work/app-out"
rmdir "$site/app"

ln -s index.html "$site/link.html"
must_fail "a symlink" deploy/site/assemble.sh "$site" "$dist" "$work/link-out"
rm "$site/link.html"

printf '%s\n' '/old /new 301' > "$site/_redirects"
must_fail "an existing redirects file" deploy/site/assemble.sh "$site" "$dist" "$work/redir-out"
rm "$site/_redirects"

mkdir "$work/exists"
must_fail "an existing output directory" deploy/site/assemble.sh "$site" "$dist" "$work/exists"
must_fail "an output inside the site" deploy/site/assemble.sh "$site" "$dist" "$site/nested"
must_fail "the same directory for both inputs" deploy/site/assemble.sh "$site" "$site" "$work/same-out"

stamp=$work/stamp
: > "$stamp"
fake=$work/wrangler
cat > "$fake" <<EOF
#!/bin/sh
printf '%s\n' ran >> "$stamp"
exit 99
EOF
chmod +x "$fake"

publish() {
  env \
    CLOUDFLARE_API_TOKEN="${CLOUDFLARE_API_TOKEN-}" \
    CLOUDFLARE_ACCOUNT_ID="${CLOUDFLARE_ACCOUNT_ID-}" \
    CLOUDFLARE_PAGES_PROJECT="${CLOUDFLARE_PAGES_PROJECT-}" \
    deploy/site/publish.sh "$fake" "$out" master aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa "Publish the site" production
}

unset CLOUDFLARE_API_TOKEN CLOUDFLARE_ACCOUNT_ID CLOUDFLARE_PAGES_PROJECT
must_fail "a missing token" publish
test ! -s "$stamp"

CLOUDFLARE_API_TOKEN='local token'
must_fail "a token with a space" publish
test ! -s "$stamp"

CLOUDFLARE_API_TOKEN=local-test-token
CLOUDFLARE_ACCOUNT_ID=zz
must_fail "a bad account id" publish
test ! -s "$stamp"

CLOUDFLARE_ACCOUNT_ID=0123456789abcdef0123456789abcdef
CLOUDFLARE_PAGES_PROJECT=Example
must_fail "a bad project name" publish
test ! -s "$stamp"

CLOUDFLARE_PAGES_PROJECT=example
must_fail "a missing wrangler" \
  env CLOUDFLARE_API_TOKEN=local-test-token \
    CLOUDFLARE_ACCOUNT_ID=0123456789abcdef0123456789abcdef \
    CLOUDFLARE_PAGES_PROJECT=example \
    deploy/site/publish.sh "$work/missing-wrangler" "$out" master aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa "Publish the site" production
test ! -s "$stamp"

bad=$work/bad-out
cp -a "$out" "$bad"
cp "$empty_config" "$bad/app/config.json"
must_fail "a placeholder config" \
  env CLOUDFLARE_API_TOKEN=local-test-token \
    CLOUDFLARE_ACCOUNT_ID=0123456789abcdef0123456789abcdef \
    CLOUDFLARE_PAGES_PROJECT=example \
    deploy/site/publish.sh "$fake" "$bad" master aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa "Publish the site" production
test ! -s "$stamp"

must_fail "a bad branch" \
  env CLOUDFLARE_API_TOKEN=local-test-token \
    CLOUDFLARE_ACCOUNT_ID=0123456789abcdef0123456789abcdef \
    CLOUDFLARE_PAGES_PROJECT=example \
    deploy/site/publish.sh "$fake" "$out" -master aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa "Publish the site" production
test ! -s "$stamp"

must_fail "a bad commit" \
  env CLOUDFLARE_API_TOKEN=local-test-token \
    CLOUDFLARE_ACCOUNT_ID=0123456789abcdef0123456789abcdef \
    CLOUDFLARE_PAGES_PROJECT=example \
    deploy/site/publish.sh "$fake" "$out" master abc "Publish the site" production
test ! -s "$stamp"

must_fail "a message with a newline" \
  env CLOUDFLARE_API_TOKEN=local-test-token \
    CLOUDFLARE_ACCOUNT_ID=0123456789abcdef0123456789abcdef \
    CLOUDFLARE_PAGES_PROJECT=example \
    deploy/site/publish.sh "$fake" "$out" master aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa "$(printf 'Publish\nthe site')" production
test ! -s "$stamp"

must_fail "a bad mode" \
  env CLOUDFLARE_API_TOKEN=local-test-token \
    CLOUDFLARE_ACCOUNT_ID=0123456789abcdef0123456789abcdef \
    CLOUDFLARE_PAGES_PROJECT=example \
    deploy/site/publish.sh "$fake" "$out" master aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa "Publish the site" staging
test ! -s "$stamp"

must_fail "the wrong number of arguments" deploy/site/publish.sh "$fake"
test ! -s "$stamp"

# The dispatch passed deploy/site/node_modules/.bin/wrangler, a path relative to
# the repository, and publish.sh then changed into the assembled directory.
start=$work/start
mkdir -p "$start/bin"
rel_stamp=$work/rel-stamp
: > "$rel_stamp"
cat > "$start/bin/wrangler" <<EOF
#!/bin/sh
pwd > "$rel_stamp"
exit 0
EOF
chmod +x "$start/bin/wrangler"
(
  cd "$start"
  status=0
  ( cd "$out"; bin/wrangler ) || status=$?
  test "$status" -eq 127
  test ! -s "$rel_stamp"
  resolved=$("$root/deploy/site/absolute.sh" bin/wrangler)
  case $resolved in
    /*) ;;
    *)
      echo "check.sh: absolute.sh returned a relative path" >&2
      exit 1
      ;;
  esac
  ( cd "$out"; "$resolved" )
)
test "$(cat "$rel_stamp")" = "$(cd "$out" && pwd)"
python3 - <<'PY'
from pathlib import Path
text = Path("deploy/site/pages-upload.sh").read_text()
resolve = text.find("absolute.sh")
change = text.find('cd "$output_real"')
if resolve < 0 or change < 0 or resolve > change:
    raise SystemExit("pages-upload.sh resolves WRANGLER after it changes directory")
PY

preview_dist=$work/preview-dist
mkdir -p "$preview_dist/assets"
printf '%s\n' '<script src="/r/demo-branch/app/assets/index.js"></script>' > "$preview_dist/index.html"
printf '%s\n' 'console.log(1)' > "$preview_dist/assets/index.js"
cp "$cfg" "$preview_dist/config.json"
preview_out=$work/preview-out
deploy/site/assemble-preview.sh "$preview_dist" "$preview_out" demo-branch
test -f "$preview_out/index.html"
test -f "$preview_out/r/demo-branch/app/index.html"
test -f "$preview_out/r/demo-branch/app/config.json"
printf '%s\n' '/r/demo-branch/app /r/demo-branch/app/ 301' > "$work/preview-redirects"
cmp -s "$work/preview-redirects" "$preview_out/_redirects"
pr_out=$work/pr-out
deploy/site/assemble-preview.sh "$preview_dist" "$pr_out" pr-42
test -f "$pr_out/r/pr-42/app/index.html"
must_fail "a bad preview slug" deploy/site/assemble-preview.sh "$preview_dist" "$work/bad-slug" 'Bad_Slug'
must_fail "preview publish of a production tree" \
  env CLOUDFLARE_API_TOKEN=local-test-token \
    CLOUDFLARE_ACCOUNT_ID=0123456789abcdef0123456789abcdef \
    CLOUDFLARE_PAGES_PROJECT=example \
    deploy/site/publish.sh "$fake" "$out" preview aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa "Publish preview" preview
test ! -s "$stamp"
