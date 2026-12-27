#!/usr/bin/env bash
# Seed the preview demo account on-host and prove cookie log-in on loopback.
#   deploy/preview/ci-verify.sh OUT_DIR SECRET_DIR
# Uses SSH_* from the environment, as with-ssh.sh sets them.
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
run_on_host=$here/pr/run-on-host.sh

mkdir -p "$out_dir" "$secret_dir"
umask 077
password_file=$(mktemp)
trap 'rm -f "$password_file"' EXIT

username=demo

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
  printf '%s\n' "$password" > "$password_file"
else
  python3 -c 'import secrets; print(secrets.token_urlsafe(24))' > "$password_file"
fi
cp "$password_file" "$secret_dir/demo.password"
chmod 600 "$secret_dir/demo.password"

set +e
delete_err=$(mktemp)
"$run_on_host" delete-account "$username" >"$delete_err" 2>&1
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
"$run_on_host" seed shared < "$password_file" | tee "$seed_log"

cookie_json=$out_dir/cookie-wire.json
"$run_on_host" verify-cookie < "$password_file" > "$cookie_json"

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
