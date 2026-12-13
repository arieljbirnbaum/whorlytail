#!/usr/bin/env python3
"""Populate a preview API with one account, one plan, and a small backlog.

Usage:
  seed-fixtures.py API_ORIGIN SERVER_NAME USERNAME TIME_ZONE

Reads two lines from stdin: the invite code, then the password. Neither is
written to the process arguments. Prints non-secret summary lines to stdout.
"""

from __future__ import annotations

import json
import re
import sys
import urllib.error
import urllib.request
import uuid
from datetime import datetime, timedelta, timezone

USAGE = "usage: seed-fixtures.py API_ORIGIN SERVER_NAME USERNAME TIME_ZONE"


def die(message: str) -> None:
    print(f"seed-fixtures.py: {message}", file=sys.stderr)
    raise SystemExit(1)


def server_name_ok(value: str) -> bool:
    if len(value) < 1 or len(value) > 253:
        return False
    for character in value:
        if character not in "abcdefghijklmnopqrstuvwxyz0123456789.-":
            return False
    return True


def origin_ok(value: str) -> bool:
    https = re.fullmatch(r"https://([a-z0-9.-]+)(?::([0-9]{1,5}))?", value)
    if https is not None:
        return server_name_ok(https.group(1))
    # On-host preview verify talks to the service loopback, never through Cloudflare.
    loopback = re.fullmatch(r"http://127\.0\.0\.1(?::([0-9]{1,5}))?", value)
    if loopback is None:
        return False
    if loopback.group(1) is None:
        return True
    port = int(loopback.group(1))
    return 1 <= port <= 65535


def username_ok(value: str) -> bool:
    if len(value) < 1 or len(value) > 64:
        return False
    return all(
        ("a" <= character <= "z")
        or ("0" <= character <= "9")
        or character in "._-"
        for character in value
    )


def post_json(
    api_origin: str,
    path: str,
    body: object,
    authorization: str | None,
) -> tuple[int, object]:
    payload = json.dumps(body).encode("utf-8")
    headers = {
        "Content-Type": "application/json",
        "Accept": "application/json",
    }
    if authorization is not None:
        headers["Authorization"] = authorization
    request = urllib.request.Request(
        api_origin + path,
        data=payload,
        headers=headers,
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=60) as response:
            raw = response.read()
            status = response.getcode()
    except urllib.error.HTTPError as error:
        raw = error.read()
        status = error.code
    except urllib.error.URLError as error:
        die(f"could not reach {api_origin}{path}: {error.reason}")
    try:
        parsed: object = json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError):
        die(f"{path} answered HTTP {status} with a non-JSON body")
    return status, parsed


def require_accepted(path: str, status: int, body: object) -> int:
    if status != 200 or not isinstance(body, dict) or "accepted" not in body:
        die(f"{path} refused the write: HTTP {status} {json.dumps(body)}")
    version = body.get("version")
    if not isinstance(version, int) or version < 0:
        die(f"{path} accepted without a version: {json.dumps(body)}")
    return version


def main(argv: list[str]) -> None:
    if len(argv) != 5:
        die(USAGE)
    _, api_origin, server_name, username, time_zone = argv
    if not origin_ok(api_origin):
        die(
            "API_ORIGIN must be https://host or http://127.0.0.1 "
            "with an optional port and no path"
        )
    if not server_name_ok(server_name):
        die("SERVER_NAME is not a server name")
    if not username_ok(username):
        die("USERNAME must be a lowercase account name")
    if time_zone == "" or any(character.isspace() for character in time_zone):
        die("TIME_ZONE must be a non-empty IANA name with no whitespace")

    invite = sys.stdin.readline()
    password = sys.stdin.readline()
    if not invite or not password:
        die("stdin must supply the invite on line 1 and the password on line 2")
    invite = invite.rstrip("\n")
    password = password.rstrip("\n")
    if invite == "" or password == "":
        die("invite and password must be non-empty")
    if "\n" in invite or "\n" in password:
        die("invite and password must each be a single line")

    status, body = post_json(
        api_origin,
        "/rpc",
        {
            "account": {
                "command": "signUp",
                "invite": invite,
                "username": username,
                "password": password,
                "timeZone": time_zone,
                "deliverSessionAs": "token",
            }
        },
        None,
    )
    if status != 200 or not isinstance(body, dict) or "session" not in body:
        die(f"sign-up failed: HTTP {status} {json.dumps(body)}")
    token = body["session"]
    if not isinstance(token, str) or token == "":
        die("sign-up did not return a session token")
    auth = "Bearer " + token

    plan_id = str(uuid.uuid4())
    plan = f"whorlytail://{username}@{server_name}/plan/{plan_id}"
    status, body = post_json(
        api_origin,
        "/rpc",
        {
            "plans": {
                "command": "createPlan",
                "plan": plan,
                "name": "Demo",
                "idempotencyKey": str(uuid.uuid4()),
                "version": 0,
            }
        },
        auth,
    )
    require_accepted("/rpc createPlan", status, body)

    goal_parent = f"{plan}/goal/{uuid.uuid4()}"
    goal_child = f"{plan}/goal/{uuid.uuid4()}"
    goal_blocker = f"{plan}/goal/{uuid.uuid4()}"
    version = 0

    for goal, title, description in (
        (goal_parent, "Ship preview dogfood", "Top-level work for the preview stack."),
        (goal_child, "Wire cookie login", "Child of the ship goal."),
        (goal_blocker, "Provision DNS", "Blocks the child until the host exists."),
    ):
        status, body = post_json(
            api_origin,
            "/rpc",
            {
                "plan": {
                    "plan": plan,
                    "command": "setGoal",
                    "goal": goal,
                    "title": title,
                    "description": description,
                    "idempotencyKey": str(uuid.uuid4()),
                    "version": version,
                }
            },
            auth,
        )
        version = require_accepted("/rpc setGoal", status, body)

    status, body = post_json(
        api_origin,
        "/rpc",
        {
            "plan": {
                "plan": plan,
                "command": "setParent",
                "child": goal_child,
                "parent": goal_parent,
                "idempotencyKey": str(uuid.uuid4()),
                "version": version,
            }
        },
        auth,
    )
    version = require_accepted("/rpc setParent", status, body)

    status, body = post_json(
        api_origin,
        "/rpc",
        {
            "plan": {
                "plan": plan,
                "command": "addDependencyEdge",
                "edge": {"blocker": goal_blocker, "blocked": goal_child},
                "idempotencyKey": str(uuid.uuid4()),
                "version": version,
            }
        },
        auth,
    )
    version = require_accepted("/rpc addDependencyEdge", status, body)

    track = f"{plan}/track/{uuid.uuid4()}"
    cycle = f"{plan}/cycle/{uuid.uuid4()}"
    status, body = post_json(
        api_origin,
        "/rpc",
        {
            "plan": {
                "plan": plan,
                "command": "addTrack",
                "track": track,
                "index": 0,
                "idempotencyKey": str(uuid.uuid4()),
                "version": version,
            }
        },
        auth,
    )
    version = require_accepted("/rpc addTrack", status, body)

    # Rough week around "now" so the calendar has a current cycle on first open.
    now = datetime.now(timezone.utc)
    start = (now - timedelta(days=3)).strftime("%Y-%m-%dT%H:%M:%SZ")
    end = (now + timedelta(days=4)).strftime("%Y-%m-%dT%H:%M:%SZ")
    status, body = post_json(
        api_origin,
        "/rpc",
        {
            "plan": {
                "plan": plan,
                "command": "addCycle",
                "track": track,
                "cycle": cycle,
                "interval": {
                    "startTime": {
                        "fixed": {"instant": start, "timeZone": time_zone}
                    },
                    "endTime": {
                        "fixed": {"instant": end, "timeZone": time_zone}
                    },
                },
                "idempotencyKey": str(uuid.uuid4()),
                "version": version,
            }
        },
        auth,
    )
    version = require_accepted("/rpc addCycle", status, body)

    for goal in (goal_parent, goal_child, goal_blocker):
        status, body = post_json(
            api_origin,
            "/rpc",
            {
                "plan": {
                    "plan": plan,
                    "command": "setSchedule",
                    "placement": {"goal": goal, "cycle": cycle},
                    "idempotencyKey": str(uuid.uuid4()),
                    "version": version,
                }
            },
            auth,
        )
        version = require_accepted("/rpc setSchedule", status, body)

    print(f"username={username}")
    print(f"plan={plan}")
    print(f"goalParent={goal_parent}")
    print(f"goalChild={goal_child}")
    print(f"goalBlocker={goal_blocker}")
    print(f"track={track}")
    print(f"cycle={cycle}")
    print(f"backlogVersion={version}")


if __name__ == "__main__":
    main(sys.argv)
