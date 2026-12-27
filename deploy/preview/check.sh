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
test -x deploy/preview/classify-server-paths.sh
test -x deploy/preview/check-classify-server-paths.sh
test -x deploy/preview/classify-preview-paths.sh
test -x deploy/preview/with-ssh.sh
test -x deploy/preview/pr-comment.sh
test -x deploy/preview/resolve-pr.sh
test -x deploy/preview/check-seed-live.sh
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
for refused in "" "invite" "invite\n" "invite\npassword\nthird\n"; do
  # shellcheck disable=SC2059 # the line ends are part of each case
  printf "$refused" | must_fail "seed-demo-on-host with stdin '$refused'" \
    deploy/preview/seed-demo-on-host.sh http://127.0.0.1:1 whorlytail-preview.ailurid.app demo Europe/Berlin
done

must_fail "ci-verify without args" deploy/preview/ci-verify.sh
must_fail "pr-comment without args" deploy/preview/pr-comment.sh
must_fail "check-seed-live without args" deploy/preview/check-seed-live.sh
must_fail "resolve-pr without args" deploy/preview/resolve-pr.sh
must_fail "classify-server-paths without args" deploy/preview/classify-server-paths.sh
must_fail "resolve-pr of a fork head" \
  deploy/preview/resolve-pr.sh \
  arieljbirnbaum/whorlytail \
  aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa \
  someone/whorlytail
comment() {
  deploy/preview/pr-comment.sh \
    arieljbirnbaum/whorlytail \
    1 \
    pr-1 \
    aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa \
    "3 plans" \
    whorlytail-preview.ailurid.app \
    "$1"
}
must_fail "pr-comment with the API of another pull request" comment https://api.example/r/pr-11

mkdir "$work/bin"
cat > "$work/bin/gh" <<EOF
#!/usr/bin/env bash
case "\$*" in
  *POST*) cat > "$work/comment.json" ;;
  *) echo '[]' ;;
esac
EOF
chmod +x "$work/bin/gh"
(
  export PATH=$work/bin:$PATH
  comment https://api.example/r/pr-1
)
jq -r .body "$work/comment.json" > "$work/comment"
grep -Fqx 'Preview: https://whorlytail-preview.ailurid.app/r/pr-1/app/' "$work/comment"
grep -Fq 'https://whorlytail-preview.ailurid.app/r/pr-1/app/?api=live' "$work/comment"
grep -Fqx 'API: https://api.example/r/pr-1' "$work/comment"
deploy/preview/pr/check.sh
deploy/preview/check-classify-server-paths.sh
python3 - <<'PY'
import importlib.machinery
import importlib.util
from datetime import datetime, timezone

loader = importlib.machinery.SourceFileLoader(
    "seed_fixtures", "deploy/preview/seed-fixtures.py"
)
spec = importlib.util.spec_from_loader(loader.name, loader)
module = importlib.util.module_from_spec(spec)
loader.exec_module(module)
dataset = module.build_dataset(
    datetime(2026, 12, 24, 18, 0, tzinfo=timezone.utc),
    "Europe/Berlin",
)
if len(dataset.plans) != 3:
    raise SystemExit("seed dataset must contain 3 plans")
if not 6 <= dataset.track_count <= 8:
    raise SystemExit("seed dataset must contain 6 to 8 tracks")
if not 60 <= dataset.cycle_count <= 80:
    raise SystemExit("seed dataset must contain 60 to 80 cycles")
if dataset.goal_count < 100:
    raise SystemExit("seed dataset must contain at least 100 goals")
if dataset.backlog_count < 10:
    raise SystemExit("seed dataset must contain at least 10 backlog items")
if dataset.unfinished_past_cycles < 2:
    raise SystemExit("seed dataset must contain at least 2 unfinished past cycles")
if dataset.dependency_count < 1 or dataset.parent_count < 1 or dataset.due_count < 1:
    raise SystemExit("seed dataset must contain dependencies, parents, and dues")
for plan in dataset.plans:
    edges = {}
    parent_edges = set(plan["parents"])
    for child, parent in plan["parents"]:
        edges.setdefault(child, set()).add(parent)
    for blocker, blocked in plan["dependencies"]:
        if (blocker, blocked) in parent_edges:
            raise SystemExit("seed dataset repeats a parent link as a dependency")
        edges.setdefault(blocker, set()).add(blocked)
    visiting = set()
    seen = set()

    def walk(node):
        if node in visiting:
            raise SystemExit("seed dataset contains a dependency cycle")
        if node in seen:
            return
        visiting.add(node)
        for nxt in edges.get(node, ()):
            walk(nxt)
        visiting.remove(node)
        seen.add(node)

    for node in list(edges):
        walk(node)
print("seed dataset ok")
PY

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
