#!/bin/sh
set -eu

if [ "$#" -ne 1 ]; then
  echo "write-config.sh: usage: write-config.sh OUTPUT" >&2
  exit 1
fi

output=$1

if [ -z "${WHORLYTAIL_API_ORIGIN-}" ]; then
  echo "write-config.sh: WHORLYTAIL_API_ORIGIN is not set" >&2
  exit 1
fi
if [ -z "${WHORLYTAIL_SERVER_NAME-}" ]; then
  echo "write-config.sh: WHORLYTAIL_SERVER_NAME is not set" >&2
  exit 1
fi

python3 - "$output" <<'PY'
import json
import os
import re
import sys

api = os.environ["WHORLYTAIL_API_ORIGIN"]
name = os.environ["WHORLYTAIL_SERVER_NAME"]
output = sys.argv[1]

def server_name(value):
    if len(value) < 1 or len(value) > 253:
        return False
    for character in value:
        if character not in "abcdefghijklmnopqrstuvwxyz0123456789.-":
            return False
    return True

origin = re.fullmatch(r"https://([a-z0-9.-]+)(?::([0-9]{1,5}))?(?:/r/pr-[1-9][0-9]*)?", api)
if origin is None or not server_name(origin.group(1)):
    sys.exit("write-config.sh: WHORLYTAIL_API_ORIGIN must be https://host with an optional port, and no path except /r/pr-<number>")
if not server_name(name):
    sys.exit("write-config.sh: WHORLYTAIL_SERVER_NAME is not a server name")

with open(output, "w", encoding="utf-8") as handle:
    json.dump({"apiOrigin": api, "serverName": name}, handle, indent=2)
    handle.write("\n")
PY
