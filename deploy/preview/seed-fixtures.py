#!/usr/bin/env python3
"""Populate a preview API with one account and a year-scale multi-plan dataset.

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
import urllib.parse
import urllib.request
import uuid
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

USAGE = "usage: seed-fixtures.py API_ORIGIN SERVER_NAME USERNAME TIME_ZONE"
BULK_SIZE = 40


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


def wall(local: datetime, time_zone: str) -> dict[str, object]:
    return {
        "wall": {
            "local": local.strftime("%Y-%m-%dT%H:%M:%S"),
            "timeZone": time_zone,
        }
    }


def interval(start: datetime, end: datetime, time_zone: str) -> dict[str, object]:
    return {
        "startTime": wall(start, time_zone),
        "endTime": wall(end, time_zone),
    }


def midnight(moment: datetime) -> datetime:
    return moment.replace(hour=0, minute=0, second=0, microsecond=0)


def week_start(moment: datetime) -> datetime:
    start = midnight(moment)
    return start - timedelta(days=start.weekday())


def add_months(moment: datetime, months: int) -> datetime:
    month_index = moment.month - 1 + months
    year = moment.year + month_index // 12
    month = month_index % 12 + 1
    return moment.replace(year=year, month=month, day=1)


class Dataset:
    def __init__(self, now: datetime, time_zone: str) -> None:
        self.now = now
        self.time_zone = time_zone
        self.plans: list[dict[str, object]] = []
        self.unfinished_past_cycles = 0
        self.goal_count = 0
        self.backlog_count = 0
        self.cycle_count = 0
        self.track_count = 0
        self.dependency_count = 0
        self.parent_count = 0
        self.due_count = 0

    def summary_lines(self, username: str) -> list[str]:
        return [
            f"username={username}",
            f"plans={len(self.plans)}",
            f"tracks={self.track_count}",
            f"cycles={self.cycle_count}",
            f"goals={self.goal_count}",
            f"backlog={self.backlog_count}",
            f"dependencies={self.dependency_count}",
            f"parents={self.parent_count}",
            f"dues={self.due_count}",
            f"unfinishedPastCycles={self.unfinished_past_cycles}",
        ]


def new_id() -> str:
    return str(uuid.uuid4())


def build_dataset(now: datetime, time_zone: str) -> Dataset:
    try:
        zone = ZoneInfo(time_zone)
    except ZoneInfoNotFoundError:
        die("TIME_ZONE is not a known IANA name")
    local_now = now.astimezone(zone).replace(tzinfo=None)
    dataset = Dataset(local_now, time_zone)
    studio = plan_studio(local_now)
    homestead = plan_homestead(local_now)
    health = plan_health(local_now)
    for plan in (studio, homestead, health):
        dataset.plans.append(plan)
        dataset.track_count += len(plan["tracks"])
        dataset.cycle_count += len(plan["cycles"])
        dataset.goal_count += len(plan["goals"])
        dataset.backlog_count += len(plan["backlog"])
        dataset.dependency_count += len(plan["dependencies"])
        dataset.parent_count += len(plan["parents"])
        dataset.due_count += len(plan["dues"])
        dataset.unfinished_past_cycles += plan["unfinished_past_cycles"]
    return dataset


def empty_plan(name: str) -> dict[str, object]:
    return {
        "name": name,
        "tracks": [],
        "cycles": [],
        "goals": [],
        "backlog": [],
        "parents": [],
        "dependencies": [],
        "schedule": [],
        "dues": [],
        "states": [],
        "finished_cycles": [],
        "cycle_outcomes": [],
        "unfinished_past_cycles": 0,
    }


def add_track(plan: dict[str, object], index: int) -> str:
    track_id = new_id()
    tracks = plan["tracks"]
    assert isinstance(tracks, list)
    tracks.append({"id": track_id, "index": index})
    return track_id


def add_cycle(
    plan: dict[str, object],
    track_id: str,
    start: datetime,
    end: datetime,
    now: datetime,
    finish_when_past: bool,
) -> str:
    cycle_id = new_id()
    cycles = plan["cycles"]
    assert isinstance(cycles, list)
    ended = end <= now
    current = start <= now < end
    cycles.append(
        {
            "id": cycle_id,
            "track": track_id,
            "start": start,
            "end": end,
            "ended": ended,
            "current": current,
        }
    )
    if ended and finish_when_past:
        finished = plan["finished_cycles"]
        outcomes = plan["cycle_outcomes"]
        assert isinstance(finished, list)
        assert isinstance(outcomes, list)
        finished.append(cycle_id)
        outcomes.append((cycle_id, "Closed in the seeded year."))
    elif ended:
        unfinished = plan["unfinished_past_cycles"]
        assert isinstance(unfinished, int)
        plan["unfinished_past_cycles"] = unfinished + 1
    return cycle_id


def add_goal(
    plan: dict[str, object],
    title: str,
    description: str,
    cycle_id: str | None,
    due: datetime | None,
    state: str,
) -> str:
    goal_id = new_id()
    goals = plan["goals"]
    assert isinstance(goals, list)
    goals.append({"id": goal_id, "title": title, "description": description})
    if cycle_id is None:
        backlog = plan["backlog"]
        assert isinstance(backlog, list)
        backlog.append(goal_id)
    else:
        schedule = plan["schedule"]
        assert isinstance(schedule, list)
        schedule.append((goal_id, cycle_id))
    if due is not None:
        dues = plan["dues"]
        assert isinstance(dues, list)
        dues.append((goal_id, due))
    if state != "needsAction":
        states = plan["states"]
        assert isinstance(states, list)
        states.append((goal_id, state))
    return goal_id


def add_parent(plan: dict[str, object], child: str, parent: str) -> None:
    parents = plan["parents"]
    assert isinstance(parents, list)
    parents.append((child, parent))


def add_dependency(plan: dict[str, object], blocker: str, blocked: str) -> None:
    dependencies = plan["dependencies"]
    assert isinstance(dependencies, list)
    dependencies.append((blocker, blocked))


def fill_cycle_goals(
    plan: dict[str, object],
    cycle_id: str,
    titles: tuple[str, str],
    cycle_label: str,
    ended: bool,
    current: bool,
    unfinished: bool,
    due_day: datetime,
) -> tuple[str, str]:
    if ended and not unfinished:
        first_state = "completed"
        second_state = "cancelled" if cycle_id[-1] in "02468ace" else "completed"
    elif ended and unfinished:
        first_state = "inProgress"
        second_state = "needsAction"
    elif current:
        first_state = "inProgress"
        second_state = "needsAction"
    else:
        first_state = "needsAction"
        second_state = "needsAction"
    first = add_goal(
        plan,
        f"{titles[0]} ({cycle_label})",
        "Scheduled work for this cycle.",
        cycle_id,
        due_day.replace(hour=17, minute=0, second=0),
        first_state,
    )
    second = add_goal(
        plan,
        f"{titles[1]} ({cycle_label})",
        "Follow-on work in the same cycle.",
        cycle_id,
        None,
        second_state,
    )
    add_parent(plan, second, first)
    return first, second


def lay_cycles(
    plan: dict[str, object],
    track_id: str,
    bounds: list[tuple[datetime, datetime]],
    now: datetime,
    unfinished_ended: int,
    titles: tuple[str, str],
) -> list[str]:
    cycle_ids: list[str] = []
    previous_first: str | None = None
    ended_seen = 0
    ended_total = sum(1 for _start, end in bounds if end <= now)
    leave_unfinished_from = max(0, ended_total - unfinished_ended)
    for start, end in bounds:
        ended = end <= now
        finish_when_past = True
        unfinished = False
        if ended:
            if ended_seen >= leave_unfinished_from and unfinished_ended > 0:
                finish_when_past = False
                unfinished = True
            ended_seen += 1
        cycle_id = add_cycle(plan, track_id, start, end, now, finish_when_past)
        first, _second = fill_cycle_goals(
            plan,
            cycle_id,
            titles,
            start.strftime("%Y-%m-%d"),
            ended,
            start <= now < end,
            unfinished,
            end - timedelta(days=1),
        )
        if previous_first is not None:
            add_dependency(plan, previous_first, first)
        previous_first = first
        cycle_ids.append(cycle_id)
    return cycle_ids


def stepped_bounds(
    first: datetime, step: timedelta, count: int
) -> list[tuple[datetime, datetime]]:
    return [(first + step * index, first + step * (index + 1)) for index in range(count)]


def month_bounds(first: datetime, count: int) -> list[tuple[datetime, datetime]]:
    return [
        (add_months(first, index), add_months(first, index + 1)) for index in range(count)
    ]


def quarter_bounds(first: datetime, count: int) -> list[tuple[datetime, datetime]]:
    return [
        (add_months(first, index * 3), add_months(first, (index + 1) * 3))
        for index in range(count)
    ]


def plan_studio(now: datetime) -> dict[str, object]:
    plan = empty_plan("Studio")
    delivery = add_track(plan, 0)
    craft = add_track(plan, 1)
    weekly_first = week_start(now) - timedelta(weeks=12)
    lay_cycles(
        plan,
        delivery,
        stepped_bounds(weekly_first, timedelta(days=7), 20),
        now,
        1,
        ("Ship the week's increment", "Review leftover delivery notes"),
    )
    month_first = add_months(midnight(now).replace(day=1), -6)
    lay_cycles(
        plan,
        craft,
        month_bounds(month_first, 13),
        now,
        1,
        ("Draft the monthly craft piece", "File references for the next piece"),
    )
    backlog_titles = (
        "Collect type specimens",
        "Rewrite the studio checklist",
        "Price the spring workshop",
        "Archive last year's boards",
    )
    backlog_ids = [
        add_goal(plan, title, "Unscheduled studio backlog.", None, None, "needsAction")
        for title in backlog_titles
    ]
    add_dependency(plan, backlog_ids[0], backlog_ids[1])
    add_dependency(plan, backlog_ids[1], backlog_ids[2])
    return plan


def plan_homestead(now: datetime) -> dict[str, object]:
    plan = empty_plan("Homestead")
    household = add_track(plan, 0)
    grounds = add_track(plan, 1)
    biweekly_first = week_start(now) - timedelta(weeks=12)
    lay_cycles(
        plan,
        household,
        stepped_bounds(biweekly_first, timedelta(days=14), 11),
        now,
        1,
        ("Run the household sweep", "Restock shared supplies"),
    )
    quarter_first = add_months(midnight(now).replace(day=1), -6)
    lay_cycles(
        plan,
        grounds,
        quarter_bounds(quarter_first, 4),
        now,
        0,
        ("Walk the grounds circuit", "Book the seasonal repair"),
    )
    backlog_ids = [
        add_goal(plan, title, "Unscheduled homestead backlog.", None, None, "needsAction")
        for title in (
            "Sort the attic crates",
            "Replace the hall bulbs",
            "Map the fuse board",
            "Plan the guest week",
        )
    ]
    add_dependency(plan, backlog_ids[0], backlog_ids[1])
    add_dependency(plan, backlog_ids[1], backlog_ids[2])
    return plan


def plan_health(now: datetime) -> dict[str, object]:
    plan = empty_plan("Health")
    training = add_track(plan, 0)
    clinic = add_track(plan, 1)
    recovery = add_track(plan, 2)
    ten_day_first = midnight(now) - timedelta(days=60)
    lay_cycles(
        plan,
        training,
        stepped_bounds(ten_day_first, timedelta(days=10), 11),
        now,
        1,
        ("Complete the training block", "Log recovery notes"),
    )
    clinic_first = add_months(midnight(now).replace(day=1), -6)
    lay_cycles(
        plan,
        clinic,
        month_bounds(clinic_first, 12),
        now,
        0,
        ("Prepare the clinic visit", "File the follow-up questions"),
    )
    recovery_first = week_start(now) - timedelta(weeks=10)
    lay_cycles(
        plan,
        recovery,
        stepped_bounds(recovery_first, timedelta(days=21), 8),
        now,
        0,
        ("Hold the recovery window", "Adjust the next window"),
    )
    backlog_ids = [
        add_goal(plan, title, "Unscheduled health backlog.", None, None, "needsAction")
        for title in (
            "Book the dental cleaning",
            "Replace running shoes",
            "Draft the sleep notes",
            "Renew the gym tag",
        )
    ]
    add_dependency(plan, backlog_ids[0], backlog_ids[1])
    add_dependency(plan, backlog_ids[1], backlog_ids[2])
    return plan


def plan_commands(
    plan: dict[str, object],
    plan_uri: str,
    time_zone: str,
) -> list[dict[str, object]]:
    commands: list[dict[str, object]] = []
    tracks = plan["tracks"]
    cycles = plan["cycles"]
    goals = plan["goals"]
    parents = plan["parents"]
    dependencies = plan["dependencies"]
    schedule = plan["schedule"]
    dues = plan["dues"]
    states = plan["states"]
    finished_cycles = plan["finished_cycles"]
    cycle_outcomes = plan["cycle_outcomes"]
    assert isinstance(tracks, list)
    assert isinstance(cycles, list)
    assert isinstance(goals, list)
    assert isinstance(parents, list)
    assert isinstance(dependencies, list)
    assert isinstance(schedule, list)
    assert isinstance(dues, list)
    assert isinstance(states, list)
    assert isinstance(finished_cycles, list)
    assert isinstance(cycle_outcomes, list)

    def goal_uri(goal_id: str) -> str:
        return f"{plan_uri}/goal/{goal_id}"

    def cycle_uri(cycle_id: str) -> str:
        return f"{plan_uri}/cycle/{cycle_id}"

    def track_uri(track_id: str) -> str:
        return f"{plan_uri}/track/{track_id}"

    for goal in goals:
        commands.append(
            {
                "command": "setGoal",
                "goal": goal_uri(goal["id"]),
                "title": goal["title"],
                "description": goal["description"],
            }
        )
    for child, parent in parents:
        commands.append(
            {
                "command": "setParent",
                "child": goal_uri(child),
                "parent": goal_uri(parent),
            }
        )
    for blocker, blocked in dependencies:
        commands.append(
            {
                "command": "addDependencyEdge",
                "edge": {"blocker": goal_uri(blocker), "blocked": goal_uri(blocked)},
            }
        )
    for track in tracks:
        commands.append(
            {
                "command": "addTrack",
                "track": track_uri(track["id"]),
                "index": track["index"],
            }
        )
    for cycle in cycles:
        commands.append(
            {
                "command": "addCycle",
                "track": track_uri(cycle["track"]),
                "cycle": cycle_uri(cycle["id"]),
                "interval": interval(cycle["start"], cycle["end"], time_zone),
            }
        )
    for goal_id, cycle_id in schedule:
        commands.append(
            {
                "command": "setSchedule",
                "placement": {"goal": goal_uri(goal_id), "cycle": cycle_uri(cycle_id)},
            }
        )
    for goal_id, due in dues:
        commands.append(
            {
                "command": "setDue",
                "goal": goal_uri(goal_id),
                "due": wall(due, time_zone),
            }
        )
    for goal_id, state in states:
        commands.append(
            {
                "command": "setState",
                "goal": goal_uri(goal_id),
                "state": state,
            }
        )
    for cycle_id, outcome in cycle_outcomes:
        commands.append(
            {
                "command": "setCycleOutcome",
                "cycle": cycle_uri(cycle_id),
                "outcome": outcome,
            }
        )
    for cycle_id in finished_cycles:
        commands.append({"command": "finishCycle", "cycle": cycle_uri(cycle_id)})
    return commands


def post_plan_commands(
    api_origin: str,
    auth: str,
    plan_uri: str,
    commands: list[dict[str, object]],
) -> int:
    version = 0
    for offset in range(0, len(commands), BULK_SIZE):
        chunk = commands[offset : offset + BULK_SIZE]
        status, body = post_json(
            api_origin,
            "/rpc",
            {
                "plan": {
                    "plan": plan_uri,
                    "command": "bulk",
                    "commands": chunk,
                    "idempotencyKey": str(uuid.uuid4()),
                    "version": version,
                }
            },
            auth,
        )
        version = require_accepted("/rpc bulk", status, body)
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

    dataset = build_dataset(datetime.now(timezone.utc), time_zone)
    plans_version = 0
    last_plan_version = 0
    for plan in dataset.plans:
        plan_id = new_id()
        plan_uri = f"whorlytail://{urllib.parse.quote(username, safe='')}@{server_name}/plan/{plan_id}"
        status, body = post_json(
            api_origin,
            "/rpc",
            {
                "plans": {
                    "command": "createPlan",
                    "plan": plan_uri,
                    "name": plan["name"],
                    "idempotencyKey": str(uuid.uuid4()),
                    "version": plans_version,
                }
            },
            auth,
        )
        plans_version = require_accepted("/rpc createPlan", status, body)
        commands = plan_commands(plan, plan_uri, time_zone)
        last_plan_version = post_plan_commands(api_origin, auth, plan_uri, commands)

    for line in dataset.summary_lines(username):
        print(line)
    print(f"backlogVersion={last_plan_version}")


if __name__ == "__main__":
    main(sys.argv)
