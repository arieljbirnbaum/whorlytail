#!/usr/bin/env python3
"""Prove cookie log-in against a loopback preview API (on-host, no Cloudflare).

Usage:
  verify-cookie-localhost.py API_ORIGIN SITE_ORIGIN USERNAME

API_ORIGIN must be http://127.0.0.1[:port]. SITE_ORIGIN is the allowed browser
Origin (https://whorlytail-preview.ailurid.app). Reads the password as one line
from stdin. Prints a JSON object on stdout with no secrets (no token, no
password). Exits non-zero on failure.
"""

from __future__ import annotations

import json
import re
import sys
import urllib.error
import urllib.request

USAGE = "usage: verify-cookie-localhost.py API_ORIGIN SITE_ORIGIN USERNAME"
COOKIE_NAME = "__Host-session"


def die(message: str) -> None:
    print(f"verify-cookie-localhost.py: {message}", file=sys.stderr)
    raise SystemExit(1)


def api_origin_ok(value: str) -> bool:
    match = re.fullmatch(r"http://127\.0\.0\.1(?::([0-9]{1,5}))?", value)
    if match is None:
        return False
    if match.group(1) is None:
        return True
    port = int(match.group(1))
    return 1 <= port <= 65535


def site_origin_ok(value: str) -> bool:
    match = re.fullmatch(r"https://([a-z0-9.-]+)", value)
    return match is not None


def username_ok(value: str) -> bool:
    if len(value) < 1 or len(value) > 64:
        return False
    return all(
        ("a" <= character <= "z")
        or ("0" <= character <= "9")
        or character in "._-"
        for character in value
    )


def read_password() -> str:
    password = sys.stdin.readline()
    if not password:
        die("password must be a single non-empty line on stdin")
    password = password.rstrip("\n")
    if password == "" or "\n" in password:
        die("password must be a single non-empty line on stdin")
    return password


def parse_set_cookie_headers(headers: object) -> list[str]:
    if hasattr(headers, "get_all"):
        values = headers.get_all("Set-Cookie")
        if values is not None:
            return list(values)
    raw = headers.get("Set-Cookie")
    if raw is None:
        return []
    return [raw]


def cookie_attributes(header: str) -> dict[str, str | bool]:
    parts = [part.strip() for part in header.split(";")]
    if not parts or "=" not in parts[0]:
        die("Set-Cookie header was missing a name=value pair")
    name, value = parts[0].split("=", 1)
    attrs: dict[str, str | bool] = {"name": name, "value": value}
    for part in parts[1:]:
        if "=" in part:
            key, attr_value = part.split("=", 1)
            attrs[key.lower()] = attr_value
        else:
            attrs[part.lower()] = True
    return attrs


def post(
    api_origin: str,
    path: str,
    body: object,
    origin: str,
    cookie: str | None,
) -> tuple[int, object, list[str]]:
    payload = json.dumps(body).encode("utf-8")
    headers = {
        "Content-Type": "application/json",
        "Accept": "application/json",
        "Origin": origin,
    }
    if cookie is not None:
        headers["Cookie"] = cookie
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
            set_cookies = parse_set_cookie_headers(response.headers)
    except urllib.error.HTTPError as error:
        raw = error.read()
        status = error.code
        set_cookies = parse_set_cookie_headers(error.headers)
    except urllib.error.URLError as error:
        die(f"could not reach {api_origin}{path}: {error.reason}")
    try:
        parsed: object = json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError):
        die(f"{path} answered HTTP {status} with a non-JSON body")
    return status, parsed, set_cookies


def main(argv: list[str]) -> None:
    if len(argv) != 4:
        die(USAGE)
    _, api_origin, site_origin, username = argv
    if not api_origin_ok(api_origin):
        die("API_ORIGIN must be http://127.0.0.1 with an optional port and no path")
    if not site_origin_ok(site_origin):
        die("SITE_ORIGIN must be https://host with no path")
    if not username_ok(username):
        die("USERNAME must be a lowercase account name")

    password = read_password()
    status, body, set_cookies = post(
        api_origin,
        "/rpc",
        {
            "account": {
                "command": "logIn",
                "username": username,
                "password": password,
                "deliverSessionAs": "cookie",
            }
        },
        site_origin,
        None,
    )
    if status != 200 or not isinstance(body, dict) or "accepted" not in body:
        die(f"logIn refused: HTTP {status} {json.dumps(body)}")
    if "session" in body:
        die("logIn returned a bearer session; expected cookie delivery only")

    session_header = None
    for header in set_cookies:
        attrs = cookie_attributes(header)
        if attrs.get("name") == COOKIE_NAME:
            session_header = attrs
            break
    if session_header is None:
        die(f"logIn did not Set-Cookie {COOKIE_NAME}")
    token = session_header.get("value")
    if not isinstance(token, str) or token == "":
        die(f"{COOKIE_NAME} cookie value was empty")
    if session_header.get("httponly") is not True:
        die(f"{COOKIE_NAME} must be HttpOnly")
    if session_header.get("secure") is not True:
        die(f"{COOKIE_NAME} must be Secure")
    path = session_header.get("path")
    if path != "/":
        die(f"{COOKIE_NAME} must have Path=/")

    query_status, query_body, _ = post(
        api_origin,
        "/query",
        {"profile": {"query": "account"}},
        site_origin,
        f"{COOKIE_NAME}={token}",
    )
    if query_status != 200 or not isinstance(query_body, dict):
        die(f"authenticated /query failed: HTTP {query_status} {json.dumps(query_body)}")
    profile = query_body.get("result")
    if not isinstance(profile, dict) or profile.get("username") != username:
        die("authenticated /query did not return the signed-in profile")

    report = {
        "ok": True,
        "username": username,
        "apiOrigin": api_origin,
        "siteOrigin": site_origin,
        "cookie": {
            "name": COOKIE_NAME,
            "httpOnly": True,
            "secure": True,
            "path": "/",
            "present": True,
            "sameSite": session_header.get("samesite"),
        },
        "query": {
            "status": query_status,
            "profileUsername": profile.get("username"),
            "timeZone": profile.get("timeZone"),
            "version": query_body.get("version"),
        },
    }
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main(sys.argv)
