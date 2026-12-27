#!/usr/bin/env bash
# Seed the preview demo account on-host and prove cookie log-in on loopback.
#   deploy/preview/ci-verify.sh OUT_DIR SECRET_DIR
# Requires SSH_* files, SERVICE_USER, ENV_FILE, BINARY_PATH.
# Writes non-secret report files under OUT_DIR. Writes the demo password to
# SECRET_DIR/demo.password (never printed). SPA screenshots are left to a
# Cursor cloud agent that can reach the public preview site through Cloudflare.
set -euo pipefail

if [ "$#" -ne 2 ]; then
  echo "usage: ci-verify.sh OUT_DIR SECRET_DIR" >&2
  exit 2
fi

out_dir=$1
secret_dir=$2
if [ -z "$out_dir" ] || [ -z "$secret_dir" ]; then
  echo "ci-verify.sh: OUT_DIR and SECRET_DIR are required" >&2
  exit 2
fi

here=$(cd "$(dirname "$0")" && pwd)
# shellcheck source=ssh-common.sh
. "$here/ssh-common.sh"

for name in SSH_IDENTITY_FILE SSH_KNOWN_HOSTS_FILE SERVICE_USER ENV_FILE BINARY_PATH; do
  if [ -z "${!name-}" ]; then
    echo "ci-verify.sh: $name is required" >&2
    exit 2
  fi
done

mkdir -p "$out_dir" "$secret_dir"
umask 077
password_file=$(mktemp)
trap 'rm -f "$password_file"' EXIT

server_name=whorlytail-preview.ailurid.app
site_origin=https://whorlytail-preview.ailurid.app
loopback_api=http://127.0.0.1:8711
username=demo
time_zone=Europe/Berlin

if [ -n "${DEMO_PASSWORD-}" ]; then
  password=$DEMO_PASSWORD
  unset DEMO_PASSWORD
  case $password in
    ''|*$'\n'*)
      echo "ci-verify.sh: DEMO_PASSWORD must be a single non-empty line" >&2
      exit 2
      ;;
  esac
  password_length=${#password}
  if [ "$password_length" -lt 8 ] || [ "$password_length" -gt 255 ]; then
    echo "ci-verify.sh: DEMO_PASSWORD must be 8 to 255 characters" >&2
    exit 2
  fi
  printf '%s' "$password" > "$password_file"
else
  python3 -c 'import secrets; print(secrets.token_urlsafe(24), end="")' > "$password_file"
fi
cp "$password_file" "$secret_dir/demo.password"
chmod 600 "$secret_dir/demo.password"

set +e
delete_err=$(mktemp)
"$here/delete-account.sh" "$username" >"$delete_err" 2>&1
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
invite=$("$here/issue-invite.sh")
printf '%s\n%s\n' "$invite" "$(cat "$password_file")" | "$here/seed-demo-on-host.sh" \
  "$loopback_api" \
  "$server_name" \
  "$username" \
  "$time_zone" | tee "$seed_log"

preview_ssh_put "$here/verify-cookie-localhost.py" \
  /tmp/whorlytail-preview-verify/verify-cookie-localhost.py

cookie_json=$out_dir/cookie-wire.json
preview_ssh \
  "python3 /tmp/whorlytail-preview-verify/verify-cookie-localhost.py $(printf '%q' "$loopback_api") $(printf '%q' "$site_origin") $(printf '%q' "$username")" \
  < "$password_file" > "$cookie_json"

python3 - "$out_dir" "$seed_log" "$cookie_json" <<'PY'
import json
import pathlib
import sys

out_dir = pathlib.Path(sys.argv[1])
seed_log = pathlib.Path(sys.argv[2])
cookie_path = pathlib.Path(sys.argv[3])
cookie = json.loads(cookie_path.read_text(encoding="utf-8"))
if cookie.get("ok") is not True:
    raise SystemExit("cookie wire report was not ok")
seed = {}
for line in seed_log.read_text(encoding="utf-8").splitlines():
    if "=" not in line:
        continue
    key, value = line.split("=", 1)
    seed[key] = value
report = {
    "ok": True,
    "seed": seed,
    "cookieWire": cookie,
    "notes": [
        "Seed and cookie wire proof ran on the preview host against http://127.0.0.1:8711.",
        "SPA screenshots are taken by a Cursor cloud agent against the public preview site.",
    ],
}
(out_dir / "report.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
required = ["seed-summary.txt", "cookie-wire.json", "report.json"]
for name in required:
    path = out_dir / name
    if not path.is_file() or path.stat().st_size == 0:
        raise SystemExit(f"missing or empty artifact: {name}")
print("artifacts ok")
PY

preview_ssh "rm -rf /tmp/whorlytail-preview-verify" || true
