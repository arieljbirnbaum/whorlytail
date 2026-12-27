#!/usr/bin/env python3
"""Check routing, cookies and isolation of two pull request APIs through the proxy.

Usage:
  check-live.py PROXY_PORT SITE_ORIGIN PR_NUMBER OTHER_PR_NUMBER

Both pull requests have the account "demo" with the password on stdin. The shared
preview has no such account. Prints one line per check and never the password.
"""

from __future__ import annotations

from http.client import HTTPConnection
from http.cookies import SimpleCookie
import json
import sys


class Reply:
    def __init__(self, status: int, headers: dict[str, str], body: object) -> None:
        self.status = status
        self.headers = headers
        self.body = body


def send(port: int, method: str, path: str, headers: dict[str, str], body: object) -> Reply:
    connection = HTTPConnection("127.0.0.1", port, timeout=30)
    payload = None if body is None else json.dumps(body)
    connection.request(
        method,
        path,
        body=payload,
        headers={"Host": "preview-api.test", "Content-Type": "application/json", **headers},
    )
    response = connection.getresponse()
    text = response.read().decode("utf-8")
    connection.close()
    try:
        parsed: object = json.loads(text)
    except json.JSONDecodeError:
        parsed = text
    return Reply(
        response.status,
        {name.lower(): value for name, value in response.getheaders()},
        parsed,
    )


def expect(label: str, passed: bool) -> None:
    if not passed:
        raise SystemExit(f"check-live.py: failed: {label}")
    print(f"ok: {label}")


def log_in(username: str, password: str) -> dict[str, object]:
    return {
        "account": {
            "command": "logIn",
            "username": username,
            "password": password,
            "deliverSessionAs": "cookie",
        }
    }


PROFILE = {"profile": {"query": "account"}}


def main(argv: list[str]) -> None:
    if len(argv) != 5:
        raise SystemExit(__doc__)
    port = int(argv[1])
    site = argv[2]
    prefix = f"/r/pr-{argv[3]}"
    other_prefix = f"/r/pr-{argv[4]}"
    password = sys.stdin.readline().rstrip("\n")
    from_site = {"Origin": site}

    preflight = send(
        port,
        "OPTIONS",
        f"{prefix}/rpc",
        {
            **from_site,
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "content-type",
        },
        None,
    )
    expect(
        "a preflight keeps the CORS answer",
        preflight.status < 300
        and preflight.headers.get("access-control-allow-origin") == site
        and preflight.headers.get("access-control-allow-credentials") == "true",
    )
    foreign = send(port, "OPTIONS", f"{prefix}/rpc", {"Origin": "https://foreign.test"}, None)
    expect(
        "a foreign origin is not allowed",
        "access-control-allow-origin" not in foreign.headers,
    )

    session = send(port, "POST", f"{prefix}/rpc", from_site, log_in("demo", password))
    expect("log-in works through the prefix", session.status == 200)
    cookies = SimpleCookie(session.headers["set-cookie"])
    expect(
        "the session cookie is the pull request one",
        list(cookies) == ["__Secure-whorlytail-pr-session"],
    )
    cookie = cookies["__Secure-whorlytail-pr-session"]
    expect("the cookie path is the pull request path", cookie["path"] == f"{prefix}/")
    expect(
        "the cookie stays Secure, HttpOnly and SameSite=Strict, and is not shared by domain",
        bool(cookie["secure"])
        and bool(cookie["httponly"])
        and cookie["samesite"] == "Strict"
        and cookie["domain"] == "",
    )
    token = cookie.value
    signed_in = {**from_site, "Cookie": f"__Secure-whorlytail-pr-session={token}"}

    def profile(path: str, headers: dict[str, str]) -> Reply:
        return send(port, "POST", f"{path}/query", headers, PROFILE)

    own = profile(prefix, signed_in)
    expect("the cookie signs in to its own pull request", own.status == 200)
    beside_shared = profile(
        prefix,
        {
            **from_site,
            "Cookie": f"__Host-session=shared; __Secure-whorlytail-pr-session={token}",
        },
    )
    expect("a shared preview cookie beside it changes nothing", beside_shared.status == 200)
    expect(
        "a session of one pull request is refused by another",
        profile(other_prefix, signed_in).status == 401,
    )
    expect("it is refused by the shared preview", profile("", signed_in).status == 401)
    expect(
        "a __Host-session cookie is not passed to a pull request",
        profile(prefix, {**from_site, "Cookie": f"__Host-session={token}"}).status == 401,
    )
    # The server hangs up on such a body, and the proxy then does the same.
    try:
        too_large = send(port, "POST", f"{prefix}/rpc", from_site, {"padding": "x" * 3_000_000}).status
    except ConnectionError:
        too_large = 0
    expect("a body over the server's limit is refused", too_large in (413, 404, 0))
    expect("and the next request works", profile(prefix, signed_in).status == 200)
    twice = f"__Secure-whorlytail-pr-session={token}"
    expect(
        "a session cookie sent twice is refused, as the server does",
        profile(prefix, {**from_site, "Cookie": f"{twice}; {twice}"}).status == 401,
    )
    expect(
        "the demo account is not in the shared preview",
        send(port, "POST", "/rpc", from_site, log_in("demo", password)).status != 200,
    )

    log_out = send(port, "POST", f"{prefix}/rpc", signed_in, {"logOut": {}})
    cleared = SimpleCookie(log_out.headers.get("set-cookie", ""))
    expect(
        "log-out clears the same cookie",
        log_out.status == 200
        and "__Secure-whorlytail-pr-session" in cleared
        and cleared["__Secure-whorlytail-pr-session"]["path"] == f"{prefix}/"
        and cleared["__Secure-whorlytail-pr-session"]["max-age"] == "0",
    )
    expect("the session is over", profile(prefix, signed_in).status == 401)
    expect(
        "a pull request without an instance is not found",
        send(port, "OPTIONS", "/r/pr-999999/rpc", {}, None).status == 404,
    )


if __name__ == "__main__":
    main(sys.argv)
