#!/usr/bin/env bash
# Local checks for the preview scripts and settings. Calls no API and needs no Docker.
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

grep -q 'kind: log' deploy/preview/config.yaml
grep -q '__APP_ORIGIN__' deploy/preview/config.yaml
grep -q 'kind: smtp' deploy/server/config.yaml
# Preview must not ship the production SMTP delivery block.
if grep -q 'smtp.mx.cloudflare.net' deploy/preview/config.yaml; then
  echo "check.sh: preview config must not name the production SMTP host" >&2
  exit 1
fi
# A preview runs with the settings of production, except for mail.
without_mail() {
  awk '/^[^[:space:]#]/ { mail = /^mail:/ } !mail && !/^[[:space:]]*(#|$)/' "$1"
}
diff <(without_mail deploy/server/config.yaml) <(without_mail deploy/preview/config.yaml)
# Production unit must allow egress for SMTP/DNS (no IPAddressDeny).
if grep -q '^IPAddressDeny=' deploy/server/whorlytail-server.service.template; then
  echo "check.sh: service template must not set IPAddressDeny (blocks SMTP/DNS)" >&2
  exit 1
fi

# These two run what a pull request contains.
must_fail "a secret or write access in a pull request workflow" \
  grep -nE 'secrets\.|environment:|: write' .github/workflows/preview-pr.yml .github/workflows/preview-pr-close.yml
# These two hold the secrets, so they may not check out or run what a pull request contains.
must_fail "pull request code in a deploy workflow" \
  grep -nE 'ref:|docker (run|load|build)|check-image' .github/workflows/preview-pr-deploy.yml .github/workflows/preview-pr-cleanup.yml

must_fail "seed-fixtures without args" python3 deploy/preview/seed-fixtures.py

printf '' | must_fail "seed-fixtures with empty stdin" \
  python3 deploy/preview/seed-fixtures.py \
  https://preview.whorlytail.test \
  preview.whorlytail.test \
  demo \
  Europe/Berlin

printf '%s\n' invite | must_fail "seed-fixtures with only an invite" \
  python3 deploy/preview/seed-fixtures.py \
  https://preview.whorlytail.test \
  preview.whorlytail.test \
  demo \
  Europe/Berlin

must_fail "seed-fixtures with a path in the API origin" \
  python3 deploy/preview/seed-fixtures.py \
  https://preview.whorlytail.test/rpc \
  preview.whorlytail.test \
  demo \
  Europe/Berlin <<'EOF'
invite
password-long-enough
EOF

must_fail "seed-fixtures with an uppercase username" \
  python3 deploy/preview/seed-fixtures.py \
  https://preview.whorlytail.test \
  preview.whorlytail.test \
  Demo \
  Europe/Berlin <<'EOF'
invite
password-long-enough
EOF

must_fail "check-seed-live without args" deploy/preview/check-seed-live.sh
must_fail "check-image without args" deploy/preview/check-image.sh

mkdir "$work/bin"
cat > "$work/bin/gh" <<EOF
#!/usr/bin/env bash
case "\$*" in
  *POST*|*PATCH*)
    [ ! -e "$work/refuse-comments" ] || exit 1
    printf '%s\n' "\$*" > "$work/comment-call"; cat > "$work/comment.json" ;;
  *pulls/2*) echo open ;;
  *pulls/404*) exit 1 ;;
  *pulls/*) echo closed ;;
  *) cat "$work/comments.json" ;;
esac
EOF
# Answers with the file named after the procedure, and keeps each request.
cat > "$work/bin/curl" <<EOF
#!/usr/bin/env bash
set -euo pipefail
printf '%s\n' "\$*" >> "$work/requests"
while [ "\$#" -gt 1 ]; do
  case \$1 in
    --output) output=\$2 ;;
    --header) cat "\${2#@}" > "$work/sent-headers" ;;
  esac
  shift
done
cat "$work/\${1##*/}.json" > "\$output"
cat "$work/status"
EOF
chmod +x "$work/bin/gh" "$work/bin/curl"

commit=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
comment() {
  PATH=$work/bin:$PATH deploy/preview/pr-comment.sh deployed arieljbirnbaum/whorlytail 1 "$commit" "$1"
}
comment_removed() {
  PATH=$work/bin:$PATH deploy/preview/pr-comment.sh removed arieljbirnbaum/whorlytail 1
}
must_fail "pr-comment without args" deploy/preview/pr-comment.sh
must_fail "pr-comment removed with an origin" deploy/preview/pr-comment.sh removed arieljbirnbaum/whorlytail 1 "$commit" https://preview.example
must_fail "pr-comment with an http origin" comment http://preview.example
must_fail "pr-comment with a path" comment https://preview.example/app/
echo '[{"id":5,"user":{"login":"someone"},"body":"<!-- whorlytail-preview -->"}]' > "$work/comments.json"
comment_removed
test ! -e "$work/comment-call"
comment https://preview.example
grep -q 'POST' "$work/comment-call"
jq -r .body "$work/comment.json" > "$work/comment"
grep -Fqx 'Preview: https://preview.example/' "$work/comment"
grep -Fqx 'Live API: https://preview.example/?api=live' "$work/comment"
grep -Fq "$commit" "$work/comment"
echo '[{"id":7,"user":{"login":"github-actions[bot]"},"body":"<!-- whorlytail-preview --> old"}]' > "$work/comments.json"
comment https://preview.example
grep -q 'PATCH .*/issues/comments/7 ' "$work/comment-call"
comment_removed
must_fail "links to a removed preview" grep -q 'https://' "$work/comment.json"

with_dokploy() {
  PATH=$work/bin:$PATH \
    DOKPLOY_URL=https://dokploy.example \
    DOKPLOY_PREVIEW_APPLICATION_ID=application \
    DOKPLOY_API_KEY=key-value \
    CF_ACCESS_CLIENT_ID=id-value \
    CF_ACCESS_CLIENT_SECRET=secret-value \
    "$@"
}
dokploy() {
  with_dokploy deploy/preview/dokploy-preview.sh "$@"
}
test "$(dokploy configured)" = "configured=true"
test "$(DOKPLOY_URL=https://dokploy.example deploy/preview/dokploy-preview.sh configured 2>"$work/notice")" = "configured=false"
grep -q '^::notice .*DOKPLOY_PREVIEW_APPLICATION_ID DOKPLOY_API_KEY CF_ACCESS_CLIENT_ID CF_ACCESS_CLIENT_SECRET' "$work/notice"
must_fail "dokploy-preview without args" dokploy
must_fail "dokploy-preview without a tag" dokploy deploy
must_fail "dokploy-preview with another tag" dokploy deploy latest
must_fail "dokploy-preview without settings" deploy/preview/dokploy-preview.sh deploy pr-1

printf 200 > "$work/status"
echo '{"previewDeploymentId":"one","url":"http://preview-1.example"}' > "$work/previewDeployment.create.json"
test "$(dokploy deploy pr-1)" = "https://preview-1.example"
grep -Fqx 'x-api-key: key-value' "$work/sent-headers"
grep -Fqx 'CF-Access-Client-Id: id-value' "$work/sent-headers"
grep -Fqx 'CF-Access-Client-Secret: secret-value' "$work/sent-headers"
echo '{"previewDeploymentId":"one","url":null}' > "$work/previewDeployment.create.json"
must_fail "a preview without a url" dokploy deploy pr-1
printf 302 > "$work/status"
must_fail "a redirect to a sign-in page" dokploy deploy pr-1
printf 400 > "$work/status"
echo '{"message":"The preview limit is reached"}' > "$work/previewDeployment.create.json"
must_fail "a refused preview" dokploy deploy pr-1 2> "$work/refusal"
grep -q 'HTTP 400: The preview limit is reached' "$work/refusal"

printf 200 > "$work/status"
echo true > "$work/previewDeployment.delete.json"
echo '[{"previewDeploymentId":"one","imageTag":"pr-1"},{"previewDeploymentId":"ten","imageTag":"pr-10"}]' > "$work/previewDeployment.all.json"
test "$(dokploy remove pr-1)" = "removed preview one of pr-1"
test "$(dokploy remove pr-2)" = "no preview of pr-2"

echo '[{"previewDeploymentId":"one","imageTag":"pr-1"},{"previewDeploymentId":"two","imageTag":"pr-2"},{"previewDeploymentId":"none","imageTag":null},{"previewDeploymentId":"other","imageTag":"latest"}]' > "$work/previewDeployment.all.json"
test "$(dokploy tags)" = $'pr-1\npr-2'
must_fail "remove-closed without a repository" with_dokploy deploy/preview/remove-closed.sh
with_dokploy deploy/preview/remove-closed.sh arieljbirnbaum/whorlytail > "$work/removed"
grep -Fqx 'removed preview one of pr-1' "$work/removed"
must_fail "removing the preview of an open pull request" grep -q 'preview two' "$work/removed"
echo '[{"previewDeploymentId":"lost","imageTag":"pr-404"},{"previewDeploymentId":"one","imageTag":"pr-1"}]' > "$work/previewDeployment.all.json"
must_fail "a failed lookup" with_dokploy deploy/preview/remove-closed.sh arieljbirnbaum/whorlytail > "$work/removed" 2> "$work/refusal"
grep -Fqx 'removed preview one of pr-1' "$work/removed"
grep -Fqx 'remove-closed.sh: failed for pr-404' "$work/refusal"
touch "$work/refuse-comments"
must_fail "a failed comment" with_dokploy deploy/preview/remove-closed.sh arieljbirnbaum/whorlytail > "$work/removed" 2> "$work/refusal"
must_fail "removing a preview whose comment still links to it" grep -q '^removed preview' "$work/removed"
rm "$work/refuse-comments"

# A secret on a command line would be visible to every process of the machine.
must_fail "a secret in a curl argument" grep -E 'key-value|id-value|secret-value' "$work/requests"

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
  https://preview.whorlytail.test \
  preview.whorlytail.test \
  demo \
  Europe/Berlin <<'EOF'
invite
password-long-enough
EOF

must_fail "seed-fixtures with a non-loopback http origin" \
  python3 deploy/preview/seed-fixtures.py \
  http://example.com \
  preview.whorlytail.test \
  demo \
  Europe/Berlin <<'EOF'
invite
password-long-enough
EOF

python3 -m py_compile deploy/preview/seed-fixtures.py
echo "preview helpers ok"
