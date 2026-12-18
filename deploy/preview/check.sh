#!/usr/bin/env bash
# Local checks for preview helper scripts. Does not SSH and does not call an API.
set -euo pipefail

root=$(cd "$(dirname "$0")/../.." && pwd)
cd "$root"

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

must_fail() {
  local label=$1
  shift
  if "$@"; then
    echo "check.sh: $label was accepted" >&2
    exit 1
  fi
}

test -x deploy/preview/issue-invite.sh
test -x deploy/preview/delete-account.sh
test -x deploy/preview/seed-demo.sh
test -x deploy/preview/seed-demo-on-host.sh
test -x deploy/preview/seed-fixtures.py
test -x deploy/preview/slugify-ref.sh
test -f deploy/preview/verify-cookie-login.mjs
test -x deploy/preview/verify-cookie-localhost.py
test -x deploy/preview/ci-verify.sh
test -f deploy/preview/config.yaml
grep -q 'kind: log' deploy/preview/config.yaml
grep -q 'https://whorlytail-preview.ailurid.app' deploy/preview/config.yaml
grep -q 'kind: smtp' deploy/server/config.yaml
# Preview must not ship the production SMTP delivery block.
if grep -q 'smtp.mx.cloudflare.net' deploy/preview/config.yaml; then
  echo "check.sh: preview config must not name the production SMTP host" >&2
  exit 1
fi
# Production unit must allow egress for SMTP/DNS (no IPAddressDeny).
if grep -q '^IPAddressDeny=' deploy/server/whorlytail-server.service.template; then
  echo "check.sh: service template must not set IPAddressDeny (blocks SMTP/DNS)" >&2
  exit 1
fi

test "$(deploy/preview/slugify-ref.sh cursor/ail-104-preview)" = "cursor-ail-104-preview"
must_fail "an empty ref slug" deploy/preview/slugify-ref.sh ""

must_fail "delete-account without a name" deploy/preview/delete-account.sh
must_fail "delete-account with a space" deploy/preview/delete-account.sh "bad name"
must_fail "seed-demo without args" deploy/preview/seed-demo.sh
must_fail "seed-fixtures without args" python3 deploy/preview/seed-fixtures.py

printf '' | must_fail "seed-fixtures with empty stdin" \
  python3 deploy/preview/seed-fixtures.py \
  https://whorlytail-api-preview.ailurid.app \
  whorlytail-preview.ailurid.app \
  demo \
  Europe/Berlin

printf '%s\n' invite | must_fail "seed-fixtures with only an invite" \
  python3 deploy/preview/seed-fixtures.py \
  https://whorlytail-api-preview.ailurid.app \
  whorlytail-preview.ailurid.app \
  demo \
  Europe/Berlin

must_fail "seed-fixtures with a path in the API origin" \
  python3 deploy/preview/seed-fixtures.py \
  https://whorlytail-api-preview.ailurid.app/rpc \
  whorlytail-preview.ailurid.app \
  demo \
  Europe/Berlin <<'EOF'
invite
password-long-enough
EOF

must_fail "seed-fixtures with an uppercase username" \
  python3 deploy/preview/seed-fixtures.py \
  https://whorlytail-api-preview.ailurid.app \
  whorlytail-preview.ailurid.app \
  Demo \
  Europe/Berlin <<'EOF'
invite
password-long-enough
EOF

must_fail "verify-cookie-login without args" \
  node deploy/preview/verify-cookie-login.mjs

must_fail "verify-cookie-localhost without args" \
  python3 deploy/preview/verify-cookie-localhost.py

must_fail "seed-demo-on-host without args" deploy/preview/seed-demo-on-host.sh

must_fail "ci-verify without args" deploy/preview/ci-verify.sh

# Refusals above must not have needed the network; a blackhole proxy catches slips.
export https_proxy=http://127.0.0.1:9
export http_proxy=http://127.0.0.1:9
must_fail "seed-fixtures against an unreachable host" \
  python3 deploy/preview/seed-fixtures.py \
  https://whorlytail-api-preview.ailurid.app \
  whorlytail-preview.ailurid.app \
  demo \
  Europe/Berlin <<'EOF'
invite
password-long-enough
EOF

must_fail "seed-fixtures with a non-loopback http origin" \
  python3 deploy/preview/seed-fixtures.py \
  http://example.com \
  whorlytail-preview.ailurid.app \
  demo \
  Europe/Berlin <<'EOF'
invite
password-long-enough
EOF

python3 -m py_compile deploy/preview/seed-fixtures.py
python3 -m py_compile deploy/preview/verify-cookie-localhost.py
echo "preview helpers ok"
