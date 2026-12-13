#!/usr/bin/env bash
# Seed the preview demo account and prove cookie log-in.
#   deploy/preview/ci-verify.sh OUT_DIR
# Requires SSH_* files, SERVICE_USER, ENV_FILE, BINARY_PATH, and NODE_PATH for
# Playwright (parent installs Chromium). Writes artifacts under OUT_DIR.
# Generates a random password in a temp file; never prints it.
set -euo pipefail

if [ "$#" -ne 1 ]; then
  echo "usage: ci-verify.sh OUT_DIR" >&2
  exit 2
fi

out_dir=$1
if [ -z "$out_dir" ]; then
  echo "ci-verify.sh: OUT_DIR is required" >&2
  exit 2
fi

here=$(cd "$(dirname "$0")" && pwd)

for name in SSH_IDENTITY_FILE SSH_KNOWN_HOSTS_FILE SERVICE_USER ENV_FILE BINARY_PATH; do
  if [ -z "${!name-}" ]; then
    echo "ci-verify.sh: $name is required" >&2
    exit 2
  fi
done

mkdir -p "$out_dir"
umask 077
password_file=$(mktemp)
trap 'rm -f "$password_file"' EXIT

api_origin=https://whorlytail-api-preview.ailurid.app
server_name=whorlytail-preview.ailurid.app
site_url=https://whorlytail-preview.ailurid.app/r/cursor-preview-dummy-29d1/app/
username=demo
time_zone=Europe/Berlin

python3 -c 'import secrets; print(secrets.token_urlsafe(24), end="")' > "$password_file"

set +e
delete_err=$(mktemp)
"$here/delete-account.sh" "$username" 2>"$delete_err"
delete_status=$?
set -e
if [ "$delete_status" -eq 0 ]; then
  echo "removed existing account before seed"
else
  if grep -Fq 'there is no account named' "$delete_err"; then
    echo "account was not present; continuing with seed"
  else
    cat "$delete_err" >&2
    rm -f "$delete_err"
    exit "$delete_status"
  fi
fi
rm -f "$delete_err"

seed_log=$out_dir/seed-summary.txt
"$here/seed-demo.sh" \
  "$api_origin" \
  "$server_name" \
  "$username" \
  "$time_zone" < "$password_file" | tee "$seed_log"

node "$here/verify-cookie-login.mjs" \
  "$site_url" \
  "$api_origin" \
  "$username" \
  "$out_dir" < "$password_file"

python3 - "$out_dir" "$seed_log" <<'PY'
import json
import pathlib
import sys

out_dir = pathlib.Path(sys.argv[1])
seed_log = pathlib.Path(sys.argv[2])
report_path = out_dir / "report.json"
report = json.loads(report_path.read_text(encoding="utf-8"))
seed = {}
for line in seed_log.read_text(encoding="utf-8").splitlines():
    if "=" not in line:
        continue
    key, value = line.split("=", 1)
    seed[key] = value
report["seed"] = seed
report_path.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
required = ["seeded-login.png", "cookie-verify.png", "report.json", "seed-summary.txt"]
for name in required:
    path = out_dir / name
    if not path.is_file() or path.stat().st_size == 0:
        raise SystemExit(f"missing or empty artifact: {name}")
print("artifacts ok")
PY
