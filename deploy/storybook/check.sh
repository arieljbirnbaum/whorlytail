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

out=$work/storybook-static
mkdir -p "$out"
printf '%s\n' '<!doctype html><title>Storybook</title>' > "$out/index.html"
printf '%s\n' '<!doctype html><title>iframe</title>' > "$out/iframe.html"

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
    CLOUDFLARE_STORYBOOK_PAGES_PROJECT="${CLOUDFLARE_STORYBOOK_PAGES_PROJECT-}" \
    deploy/storybook/publish.sh "$fake" "$out" master aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa "Publish Storybook"
}

unset CLOUDFLARE_API_TOKEN CLOUDFLARE_ACCOUNT_ID CLOUDFLARE_STORYBOOK_PAGES_PROJECT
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
CLOUDFLARE_STORYBOOK_PAGES_PROJECT=Example
must_fail "a bad project name" publish
test ! -s "$stamp"

CLOUDFLARE_STORYBOOK_PAGES_PROJECT=whorlytail-storybook
must_fail "a missing wrangler" \
  env CLOUDFLARE_API_TOKEN=local-test-token \
    CLOUDFLARE_ACCOUNT_ID=0123456789abcdef0123456789abcdef \
    CLOUDFLARE_STORYBOOK_PAGES_PROJECT=whorlytail-storybook \
    deploy/storybook/publish.sh "$work/missing-wrangler" "$out" master aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa "Publish Storybook"
test ! -s "$stamp"

missing_iframe=$work/missing-iframe
mkdir "$missing_iframe"
cp "$out/index.html" "$missing_iframe/index.html"
must_fail "a directory without iframe.html" \
  env CLOUDFLARE_API_TOKEN=local-test-token \
    CLOUDFLARE_ACCOUNT_ID=0123456789abcdef0123456789abcdef \
    CLOUDFLARE_STORYBOOK_PAGES_PROJECT=whorlytail-storybook \
    deploy/storybook/publish.sh "$fake" "$missing_iframe" master aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa "Publish Storybook"
test ! -s "$stamp"

assembled=$work/assembled
mkdir -p "$assembled/app"
cp "$out/index.html" "$assembled/index.html"
cp "$out/iframe.html" "$assembled/iframe.html"
cp "$out/index.html" "$assembled/app/index.html"
printf '%s\n' '{"apiOrigin":"https://api.example","serverName":"whorlytail.test"}' > "$assembled/app/config.json"
printf '%s\n' '/app /app/ 301' > "$assembled/_redirects"
must_fail "an assembled site" \
  env CLOUDFLARE_API_TOKEN=local-test-token \
    CLOUDFLARE_ACCOUNT_ID=0123456789abcdef0123456789abcdef \
    CLOUDFLARE_STORYBOOK_PAGES_PROJECT=whorlytail-storybook \
    deploy/storybook/publish.sh "$fake" "$assembled" master aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa "Publish Storybook"
test ! -s "$stamp"

must_fail "a bad branch" \
  env CLOUDFLARE_API_TOKEN=local-test-token \
    CLOUDFLARE_ACCOUNT_ID=0123456789abcdef0123456789abcdef \
    CLOUDFLARE_STORYBOOK_PAGES_PROJECT=whorlytail-storybook \
    deploy/storybook/publish.sh "$fake" "$out" -master aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa "Publish Storybook"
test ! -s "$stamp"

must_fail "a bad commit" \
  env CLOUDFLARE_API_TOKEN=local-test-token \
    CLOUDFLARE_ACCOUNT_ID=0123456789abcdef0123456789abcdef \
    CLOUDFLARE_STORYBOOK_PAGES_PROJECT=whorlytail-storybook \
    deploy/storybook/publish.sh "$fake" "$out" master abc "Publish Storybook"
test ! -s "$stamp"

must_fail "a message with a newline" \
  env CLOUDFLARE_API_TOKEN=local-test-token \
    CLOUDFLARE_ACCOUNT_ID=0123456789abcdef0123456789abcdef \
    CLOUDFLARE_STORYBOOK_PAGES_PROJECT=whorlytail-storybook \
    deploy/storybook/publish.sh "$fake" "$out" master aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa "$(printf 'Publish\nStorybook')"
test ! -s "$stamp"

must_fail "the wrong number of arguments" deploy/storybook/publish.sh "$fake"
test ! -s "$stamp"

must_fail "a missing Storybook project variable" \
  env CLOUDFLARE_API_TOKEN=local-test-token \
    CLOUDFLARE_ACCOUNT_ID=0123456789abcdef0123456789abcdef \
    CLOUDFLARE_PAGES_PROJECT=whorlytail \
    deploy/storybook/publish.sh "$fake" "$out" master aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa "Publish Storybook"
test ! -s "$stamp"

# The dispatch passed deploy/site/node_modules/.bin/wrangler, a path relative to
# the repository, and publish.sh then changed into the Storybook directory.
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
wrapper = Path("deploy/storybook/publish.sh").read_text()
if "pages-upload.sh" not in wrapper:
    raise SystemExit("storybook publish.sh does not call pages-upload.sh")
if "CLOUDFLARE_PAGES_PROJECT" not in wrapper:
    raise SystemExit("storybook publish.sh does not map the Pages project variable")
PY

must_fail "an unreachable Pages project" \
  env CLOUDFLARE_API_TOKEN=local-test-token \
    CLOUDFLARE_ACCOUNT_ID=0123456789abcdef0123456789abcdef \
    CLOUDFLARE_STORYBOOK_PAGES_PROJECT=whorlytail-storybook \
    deploy/storybook/publish.sh "$fake" "$out" master aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa "Publish Storybook"
test ! -s "$stamp"
