import json
import re
import sys


def server_name(value):
    if len(value) < 1 or len(value) > 253:
        return False
    for character in value:
        if character not in "abcdefghijklmnopqrstuvwxyz0123456789.-":
            return False
    return True


# API_PATH is the exact path that apiOrigin must have: "" for a whole host, or
# /r/pr-<number> for the preview API of one pull request.
if len(sys.argv) != 3:
    sys.exit("require_config.py: usage: require_config.py CONFIG API_PATH")
api_path = sys.argv[2]
if re.fullmatch(r"(?:/r/pr-[1-9][0-9]*)?", api_path) is None:
    sys.exit("require_config.py: API_PATH must be empty or /r/pr-<number>")

with open(sys.argv[1], encoding="utf-8") as handle:
    try:
        data = json.load(handle)
    except json.JSONDecodeError:
        sys.exit("require_config.py: config.json is not JSON")

if not isinstance(data, dict) or set(data) != {"apiOrigin", "serverName"}:
    sys.exit("require_config.py: config.json must name apiOrigin and serverName")

api = data["apiOrigin"]
name = data["serverName"]
if not isinstance(api, str) or not isinstance(name, str):
    sys.exit("require_config.py: config.json values must be strings")

origin = re.fullmatch(r"https://([a-z0-9.-]+)(?::([0-9]{1,5}))?(/.*)?", api)
if origin is None or not server_name(origin.group(1)):
    sys.exit("require_config.py: apiOrigin must be https://host with an optional port")
if (origin.group(3) or "") != api_path:
    sys.exit("require_config.py: apiOrigin must have " + ("the path " + api_path if api_path else "no path"))
if not server_name(name):
    sys.exit("require_config.py: serverName is not a server name")
