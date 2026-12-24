#!/usr/bin/env bash
# Seed the preview fixture dataset against a local whorlytail-server.
#   deploy/preview/check-seed-live.sh SERVER_BIN
# Starts a throwaway loopback server, issues one invite, and runs
# seed-fixtures.py. The invite and password stay off argv and logs.
set -euo pipefail

if [ "$#" -ne 1 ]; then
  echo "usage: check-seed-live.sh SERVER_BIN" >&2
  exit 2
fi

server_bin=$1
if [ -z "$server_bin" ] || [ ! -x "$server_bin" ]; then
  echo "check-seed-live.sh: SERVER_BIN must be an executable" >&2
  exit 2
fi

root=$(cd "$(dirname "$0")/../.." && pwd)
work=$(mktemp -d)
server_pid=
cleanup() {
  if [ -n "$server_pid" ]; then
    kill "$server_pid" >/dev/null 2>&1 || true
    wait "$server_pid" >/dev/null 2>&1 || true
  fi
  rm -rf "$work"
}
trap cleanup EXIT

port=18711
server_name=whorlytail.test
time_zone=Europe/Berlin
username=demo
password_file=$work/password
invite_file=$work/invite
config_file=$work/config.yaml
mkdir -p "$work/tenants"
cp "$root/harness/web/integration-config.yaml" "$config_file"
python3 - "$config_file" <<'PY'
from pathlib import Path
import sys
path = Path(sys.argv[1])
text = path.read_text(encoding="utf-8").replace("__APP_ORIGIN__", "https://whorlytail.test")
path.write_text(text, encoding="utf-8")
PY

export WHORLYTAIL_PORT=$port
export WHORLYTAIL_ACCOUNTS_DB=$work/accounts.sqlite
export WHORLYTAIL_TENANTS_DIR=$work/tenants
export WHORLYTAIL_SERVER_NAME=$server_name
export WHORLYTAIL_ALLOWED_ORIGIN=https://whorlytail.test
export WHORLYTAIL_CONFIG=$config_file

"$server_bin" serve >"$work/server.log" 2>&1 &
server_pid=$!

ready=0
for _ in $(seq 1 600); do
  if python3 - "$port" <<'PY'
from http.client import HTTPConnection
import sys
port = int(sys.argv[1])
connection = HTTPConnection("127.0.0.1", port, timeout=0.5)
try:
    connection.request("OPTIONS", "/rpc")
    connection.getresponse().read()
except OSError:
    raise SystemExit(1)
finally:
    connection.close()
PY
  then
    ready=1
    break
  fi
  sleep 0.1
done
if [ "$ready" -ne 1 ]; then
  echo "check-seed-live.sh: the local server did not start" >&2
  cat "$work/server.log" >&2
  exit 1
fi

"$server_bin" issue-invite >"$invite_file"
python3 -c 'import secrets; print(secrets.token_urlsafe(24), end="")' >"$password_file"
{
  cat "$invite_file"
  cat "$password_file"
  printf '\n'
} | python3 "$root/deploy/preview/seed-fixtures.py" \
  "http://127.0.0.1:${port}" \
  "$server_name" \
  "$username" \
  "$time_zone" >"$work/seed-summary.txt"

python3 - "$work/seed-summary.txt" <<'PY'
from pathlib import Path
import sys
summary = {}
for line in Path(sys.argv[1]).read_text(encoding="utf-8").splitlines():
    if "=" not in line:
        continue
    key, value = line.split("=", 1)
    summary[key] = value
required = {
    "username": "demo",
    "plans": "3",
}
for key, expected in required.items():
    if summary.get(key) != expected:
        raise SystemExit(f"seed summary {key}={summary.get(key)!r}, expected {expected}")
for key, minimum in (
    ("tracks", 6),
    ("cycles", 60),
    ("goals", 100),
    ("backlog", 10),
    ("dependencies", 1),
    ("parents", 1),
    ("dues", 1),
    ("unfinishedPastCycles", 2),
):
    value = summary.get(key)
    if value is None or int(value) < minimum:
        raise SystemExit(f"seed summary {key}={value!r} is below {minimum}")
print("live seed ok")
PY
