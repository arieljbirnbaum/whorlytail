#!/usr/bin/env python3
"""Check caddy.json with stand-ins for the preview servers: routes, cookies and streaming.

Usage:
  check-proxy.py CADDY_BINARY

Runs its own copy of the proxy on free ports, with routes in a temporary directory.
"""

from __future__ import annotations

from collections.abc import Callable, Iterator
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import socket
import subprocess
import sys
import tempfile
import threading
import time

COOKIE = "__Secure-whorlytail-pr-session"
SLOTS = range(18001, 18051)
CLEARED = "Expires=Thu, 01 Jan 1970 00:00:00 GMT"
ROUTE_CHANGES = 300


def expect(label: str, passed: bool) -> None:
    if not passed:
        raise SystemExit(f"check-proxy.py: failed: {label}")
    print(f"ok: {label}")


class Upstream(BaseHTTPRequestHandler):
    """Answers with its name and what it was asked. X-Set-Cookie headers become Set-Cookie."""

    protocol_version = "HTTP/1.1"
    name = ""
    first_chunk = threading.Event()
    asked: list[str] = []

    def log_message(self, format: str, *args: object) -> None:
        pass

    def do_GET(self) -> None:
        Upstream.asked.append(self.name)
        if self.path == "/slow":
            time.sleep(0.02)
        if self.path == "/early":
            self.wfile.write(b"HTTP/1.1 103 Early Hints\r\nSet-Cookie: early=1; Path=/\r\nLink: </a>\r\n\r\n")
        if self.path == "/stream":
            self.send_response(200)
            self.send_header("Transfer-Encoding", "chunked")
            self.end_headers()
            self.wfile.write(b"5\r\nfirst\r\n")
            Upstream.first_chunk.wait(10)
            self.wfile.write(b"4\r\nlast\r\n0\r\n\r\n")
            return
        body = json.dumps(
            {
                "server": self.name,
                "path": self.path,
                "host": self.headers["Host"],
                "cookies": self.headers.get_all("Cookie", []),
            }
        ).encode()
        self.send_response(200)
        for value in self.headers.get_all("X-Set-Cookie", []):
            self.send_header("Set-Cookie", value)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self) -> None:
        self.rfile.read(5)
        Upstream.first_chunk.set()
        self.rfile.read(int(self.headers["Content-Length"]) - 5)
        self.do_GET()


def start_upstream(name: str, port: int) -> ThreadingHTTPServer:
    server = ThreadingHTTPServer(("127.0.0.1", port), type(name, (Upstream,), {"name": name}))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server


def free_port() -> int:
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        return int(probe.getsockname()[1])


def free_slots(count: int) -> list[int]:
    slots = []
    for port in SLOTS:
        with socket.socket() as probe:
            if probe.connect_ex(("127.0.0.1", port)) != 0:
                slots.append(port)
    if len(slots) < count:
        raise SystemExit("check-proxy.py: too few of the instances' ports are free")
    return slots[-count:]


class Reply:
    def __init__(self, status: int, headers: list[tuple[str, str]], body: bytes) -> None:
        self.status = status
        self.headers = headers
        self.body = body

    def cookies(self) -> list[str]:
        return [value for name, value in self.headers if name == "set-cookie"]

    def seen(self) -> dict[str, object]:
        seen: dict[str, object] = json.loads(self.body)
        return seen


class Connection:
    """One keep-alive connection, as cloudflared holds it. Never connects again by itself."""

    def __init__(self, port: int) -> None:
        self.socket = socket.create_connection(("127.0.0.1", port), timeout=20)
        self.reader = self.socket.makefile("rb")

    def close(self) -> None:
        self.reader.close()
        self.socket.close()

    def send(self, path: str, headers: list[tuple[str, str]]) -> None:
        lines = "".join(f"{name}: {value}\r\n" for name, value in headers)
        self.socket.sendall(f"GET {path} HTTP/1.1\r\nHost: preview-api.test\r\n{lines}\r\n".encode())

    def head(self) -> tuple[int, list[tuple[str, str]]]:
        status_line = self.reader.readline()
        if not status_line:
            raise SystemExit("check-proxy.py: failed: the proxy closed a connection that was in use")
        headers = []
        while (line := self.reader.readline().strip()) != b"":
            name, _, value = line.decode().partition(":")
            headers.append((name.lower(), value.strip()))
        return int(status_line.split()[1]), headers

    def reply(self) -> Reply:
        status, headers = self.head()
        return Reply(status, headers, self.reader.read(int(dict(headers)["content-length"])))

    def ask(self, path: str, headers: list[tuple[str, str]]) -> Reply:
        self.send(path, headers)
        return self.reply()


@contextmanager
def running_proxy(caddy: str, routes: Path, shared_port: int) -> Iterator[int]:
    port = free_port()
    config = Path(__file__).with_name("caddy.json").read_text(encoding="utf-8")
    for installed, here in (
        ("127.0.0.1:8711", f"127.0.0.1:{port}"),
        ("127.0.0.1:8712", f"127.0.0.1:{shared_port}"),
        ("/etc/whorlytail-preview-proxy/routes", str(routes)),
    ):
        if config.count(f'"{installed}"') != 1:
            raise SystemExit(f"check-proxy.py: caddy.json does not name {installed} once")
        config = config.replace(f'"{installed}"', f'"{here}"')
    path = routes.parent / "caddy.json"
    path.write_text(config, encoding="utf-8")
    process = subprocess.Popen([caddy, "run", "--config", str(path)], stderr=subprocess.DEVNULL)
    try:
        for _ in range(100):
            with socket.socket() as probe:
                if probe.connect_ex(("127.0.0.1", port)) == 0:
                    break
            time.sleep(0.1)
        yield port
    finally:
        process.terminate()
        process.wait()


def check_request_cookies(ask: Callable[[str, list[str]], Reply]) -> None:
    cases: list[tuple[str, list[str], list[str]]] = [
        ("no cookie", [], []),
        ("the session alone", [f"{COOKIE}=abc"], ["__Host-session=abc"]),
        ("the session first", [f"{COOKIE}=abc; theme=dark"], ["__Host-session=abc"]),
        ("the session last", [f"theme=dark; {COOKIE}=abc"], ["__Host-session=abc"]),
        ("the session between others", [f"a=1; {COOKIE}=abc; b=2; c=3"], ["__Host-session=abc"]),
        ("the session without spaces", [f"a=1;{COOKIE}=abc;b=2"], ["__Host-session=abc"]),
        ("the session on the second line", ["a=1", f"{COOKIE}=abc"], ["__Host-session=abc"]),
        ("the session on the first line", [f"{COOKIE}=abc", "a=1"], ["__Host-session=abc"]),
        ("an empty session", [f"{COOKIE}="], ["__Host-session="]),
        ("the shared preview's session beside it", [f"__Host-session=shared; {COOKIE}=abc"], ["__Host-session=abc"]),
        ("the shared preview's session alone", ["__Host-session=shared"], []),
        ("only other cookies", ["a=1; b=2"], []),
        ("the session twice", [f"{COOKIE}=abc; {COOKIE}=def"], []),
        ("the same session twice", [f"{COOKIE}=abc; {COOKIE}=abc"], []),
        ("the session twice with one between", [f"{COOKIE}=abc; a=1; {COOKIE}=def"], []),
        ("the session on two lines", [f"{COOKIE}=abc", f"{COOKIE}=def"], []),
        ("a longer name", [f"x{COOKIE}=abc"], []),
        ("a longer name after a space", [f"a=1; x{COOKIE}=abc"], []),
        ("another case", [f"{COOKIE.lower()}=abc"], []),
        ("the session inside another value", [f"a={COOKIE}=abc"], []),
    ]
    for label, sent, passed_on in cases:
        expect(f"cookies: {label}", ask("/r/pr-7/x", sent).seen()["cookies"] == passed_on)
    expect("the shared preview gets its cookies as they are", ask("/x", ["a=1; __Host-session=s"]).seen()["cookies"] == ["a=1; __Host-session=s"])


def check_response_cookies(ask: Callable[[str, list[str]], Reply]) -> None:
    strict = "Secure; HttpOnly; SameSite=Strict"
    cases: list[tuple[str, list[str], list[str]]] = [
        ("none", [], []),
        (
            "a new session",
            [f"__Host-session=abc; Path=/; Max-Age=60; {strict}"],
            [f"{COOKIE}=abc; Path=/r/pr-7/; Max-Age=60; {strict}"],
        ),
        (
            "a cleared session",
            [f"__Host-session=; Path=/; Max-Age=0; {CLEARED}; {strict}"],
            [f"{COOKIE}=; Path=/r/pr-7/; Max-Age=0; {CLEARED}; {strict}"],
        ),
        (
            "a new session as the server writes it",
            ["__Host-session=abc; Path=/; Max-Age=60; HttpOnly; Secure; SameSite=Strict"],
            [f"{COOKIE}=abc; Path=/r/pr-7/; Max-Age=60; HttpOnly; Secure; SameSite=Strict"],
        ),
        (
            "a cleared session as the server writes it",
            ["__Host-session=; Path=/; Expires=Thu, 01-Jan-1970 00:00:00 GMT; Max-Age=0; HttpOnly; Secure; SameSite=Strict"],
            [f"{COOKIE}=; Path=/r/pr-7/; Expires=Thu, 01-Jan-1970 00:00:00 GMT; Max-Age=0; HttpOnly; Secure; SameSite=Strict"],
        ),
        ("the path last", [f"__Host-session=abc; {strict}; Path=/"], [f"{COOKIE}=abc; {strict}; Path=/r/pr-7/"]),
        ("another one", ["theme=dark; Path=/"], []),
        (
            "another one before the session",
            ["theme=dark; Path=/", f"__Host-session=abc; Path=/; {strict}"],
            [f"{COOKIE}=abc; Path=/r/pr-7/; {strict}"],
        ),
        (
            "another one after the session",
            [f"__Host-session=abc; Path=/; {strict}", "theme=dark; Path=/"],
            [f"{COOKIE}=abc; Path=/r/pr-7/; {strict}"],
        ),
        ("a cookie of another pull request", [f"{COOKIE}=abc; Path=/r/pr-8/"], []),
        ("a session for a whole domain", ["__Host-session=abc; Path=/; Domain=preview.test; Secure"], []),
        ("a session with a second path", ["__Host-session=abc; Path=/; Secure; Path=/r/pr-8/"], []),
        ("a session for another path", ["__Host-session=abc; Path=/r/pr-8/; Secure"], []),
    ]
    for label, sent, passed_on in cases:
        expect(f"set-cookie: {label}", ask("/r/pr-7/x", sent).cookies() == passed_on)
    expect("the shared preview's cookies stay as they are", ask("/x", ["a=1; Path=/", "b=2; Path=/"]).cookies() == ["a=1; Path=/", "b=2; Path=/"])


def check_paths(connection: Connection) -> None:
    for path, server, seen in (
        ("/rpc", "shared", "/rpc"),
        ("/r/pr-7/", "seven", "/"),
        ("/r/pr-7/rpc?a=1", "seven", "/rpc?a=1"),
        ("/r/pr-7/a%2Fb", "seven", "/a%2Fb"),
        ("/r/pr-8/rpc", "eight", "/rpc"),
    ):
        got = connection.ask(path, []).seen()
        expect(f"{path} is {server}'s {seen}", (got["server"], got["path"], got["host"]) == (server, seen, "preview-api.test"))
    for path in ("/r/", "/r/x", "/r/pr-7", "/r/pr-70/rpc", "/r/pr-07/rpc", "/r/pr-*/rpc", "/r/pr-7*/rpc", "/r/pr-7.18001/rpc", "/r/pr-/rpc", "/r/pr-9/rpc"):
        expect(f"{path} is not found", connection.ask(path, []).status == 404)


def check_lookup_files(connection: Connection, routes: Path, seven: int, shared_port: int) -> None:
    """Only a file named pr-NUMBER.PORT, with a port of the pool, leads anywhere."""

    def leads_nowhere(label: str) -> None:
        before = list(Upstream.asked)
        reply = connection.ask("/r/pr-30/x", [])
        expect(f"{label} gives 404 and reaches no server", (reply.status, Upstream.asked) == (404, before))

    leads_nowhere("a missing lookup file")
    for name in (
        "pr-30",
        "pr-30.",
        "pr-30.conf",
        "pr-30.7",
        "pr-30.0",
        f"pr-30.{shared_port}",
        "pr-30.8710",
        "pr-30.8712",
        "pr-30.17999",
        "pr-30.18000",
        "pr-30.18051",
        "pr-30.18099",
        f"pr-30.{seven}0",
        f"pr-30.x{seven}",
        f"pr-30.{seven}.old",
        f"pr-30.{seven} ",
        f"pr-30.127.0.0.1:{seven}",
        f"pr-30x.{seven}",
        f"pr-030.{seven}",
        f"xpr-30.{seven}",
        f"PR-30.{seven}",
    ):
        (routes / name).touch()
        leads_nowhere(f"a lookup file named '{name}'")
        (routes / name).unlink()
    (routes / f"pr-30.{seven}").mkdir()
    leads_nowhere("a directory in place of the lookup file")
    (routes / f"pr-30.{seven}").rmdir()
    stale = free_slots(1)[0]
    (routes / f"pr-30.{stale}").touch()
    leads_nowhere("a stale lookup file, whose server is gone")
    (routes / f"pr-30.{stale}").unlink()
    leads_nowhere("a lookup file that was removed")
    expect("the other pull request still answers", connection.ask("/r/pr-7/x", []).seen()["server"] == "seven")
    expect("the shared preview still answers", connection.ask("/x", []).seen()["server"] == "shared")


def check_streaming(port: int) -> None:
    connection = Connection(port)
    Upstream.first_chunk.clear()
    connection.send("/r/pr-7/stream", [])
    connection.head()
    expect("the start of a response arrives before its end", connection.reader.readline() + connection.reader.readline() == b"5\r\nfirst\r\n")
    Upstream.first_chunk.set()
    connection.close()

    connection = Connection(port)
    Upstream.first_chunk.clear()
    connection.socket.sendall(b"POST /r/pr-7/x HTTP/1.1\r\nHost: preview-api.test\r\nContent-Length: 10\r\n\r\nfirst")
    expect("the start of a request arrives before its end", Upstream.first_chunk.wait(10))
    connection.socket.sendall(b"last!")
    expect("the request is answered then", connection.reply().status == 200)
    connection.close()

    connection = Connection(port)
    connection.send("/r/pr-7/early", [])
    status, headers = connection.head()
    if status == 103:
        expect("an interim response sets no cookie", "set-cookie" not in dict(headers))
        status = connection.reply().status
    expect("the response after it arrives", status == 200)
    connection.close()


def check_route_changes(port: int, add: Callable[[], None], remove: Callable[[], None]) -> None:
    """A connection that stays open sees each change at once, and other requests lose nothing."""
    stop = threading.Event()
    answered = []
    lost = []

    def keep_asking() -> None:
        connection = Connection(port)
        while not stop.is_set():
            try:
                reply = connection.ask("/r/pr-8/slow", [])
            except (OSError, SystemExit, KeyError, IndexError) as error:
                lost.append(str(error))
                connection = Connection(port)
                continue
            (answered if reply.status == 200 else lost).append(str(reply.status))
        connection.close()

    askers = [threading.Thread(target=keep_asking) for _ in range(4)]
    for asker in askers:
        asker.start()
    connection = Connection(port)
    wrong = 0
    for _ in range(ROUTE_CHANGES):
        add()
        wrong += connection.ask("/r/pr-9/x", []).status != 200
        remove()
        wrong += connection.ask("/r/pr-9/x", []).status != 404
    connection.close()
    stop.set()
    for asker in askers:
        asker.join()
    expect(f"the next request after each of {2 * ROUTE_CHANGES} route changes sees it, on one connection", wrong == 0)
    expect(f"none of {len(answered)} other requests was lost meanwhile", lost == [] and len(answered) > 0)


def main(argv: list[str]) -> None:
    if len(argv) != 2:
        raise SystemExit(__doc__)
    seven, eight, nine = free_slots(3)
    shared_port = free_port()
    with tempfile.TemporaryDirectory() as directory:
        routes = Path(directory) / "routes"
        routes.mkdir()
        (routes / f"pr-7.{seven}").touch()
        (routes / f"pr-8.{eight}").touch()
        servers = [
            start_upstream("shared", shared_port),
            start_upstream("seven", seven),
            start_upstream("eight", eight),
            start_upstream("nine", nine),
        ]
        with running_proxy(argv[1], routes, shared_port) as port:
            connection = Connection(port)
            check_paths(connection)
            check_lookup_files(connection, routes, seven, shared_port)
            check_request_cookies(lambda path, cookies: connection.ask(path, [("Cookie", value) for value in cookies]))
            check_response_cookies(lambda path, cookies: connection.ask(path, [("X-Set-Cookie", value) for value in cookies]))
            connection.close()
            check_streaming(port)
            route = routes / f"pr-9.{nine}"
            check_route_changes(port, route.touch, route.unlink)
        for server in servers:
            server.shutdown()


if __name__ == "__main__":
    main(sys.argv)
