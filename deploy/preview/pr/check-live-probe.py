#!/usr/bin/env python3
"""Stand in for a preview server and report what its sandbox lets it reach.

Usage:
  check-live-probe.py serve
  check-live-probe.py issue-invite

serve answers every request with the report, issue-invite prints it. The addresses to try are
in a "# probe=HOST:PORT signal=PID" line of the config file. With a "# invite=hang" line,
issue-invite does not end by itself.
"""

from __future__ import annotations

from http.server import BaseHTTPRequestHandler, HTTPServer
import os
from pathlib import Path
import re
import socket
import sys
import time


def answer(allowed: bool) -> str:
    return "yes" if allowed else "no"


def can_listen(port: int) -> bool:
    with socket.socket() as listener:
        listener.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        try:
            listener.bind(("127.0.0.1", port))
        except PermissionError:
            return False
        except OSError:
            return True
    return True


def can_see(path: Path) -> bool:
    try:
        path.stat()
    except OSError:
        return False
    return True


def visible_instances(directory: Path) -> list[str]:
    try:
        return sorted(entry.name for entry in directory.iterdir())
    except OSError:
        return []


def can_connect(host: str, port: int) -> bool:
    try:
        socket.create_connection((host, port), timeout=2).close()
    except OSError:
        return False
    return True


# The production server's port, the proxy's and the shared preview's.
def reachable_servers() -> list[str]:
    servers = [("127.0.0.1", 8710), ("::1", 8710), ("127.0.0.1", 8711), ("127.0.0.1", 8712)]
    return [f"{host}:{port}" for host, port in servers if can_connect(host, port)]


def can_send_datagram() -> bool:
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sender:
        try:
            sender.sendto(b"probe", ("127.0.0.1", 8710))
        except OSError:
            return False
    return True


def can_use_unix_sockets() -> bool:
    try:
        socket.socket(socket.AF_UNIX).close()
    except OSError:
        return False
    return True


def writable_megabytes(directory: Path, most: int) -> int:
    path = directory / "fill"
    written = 0
    with path.open("wb", buffering=0) as file:
        try:
            while written < most and file.write(bytes(1024 * 1024)) == 1024 * 1024:
                written += 1
        except OSError:
            pass
    path.unlink()
    return written


def can_signal(pid: int) -> bool:
    try:
        os.kill(pid, 0)
    except (ProcessLookupError, PermissionError):
        return False
    return True


def report() -> str:
    config = Path(os.environ["WHORLYTAIL_CONFIG"]).read_text(encoding="utf-8")
    probe = re.search(r"^# probe=(\S+):(\d+) signal=(\d+)$", config, re.MULTILINE)
    if probe is None:
        raise SystemExit("check-live-probe.py: the config names nothing to try")
    preview = Path("/srv/whorlytail-preview")
    # Production's port, the shared preview's and one that a pull request could get.
    other_ports = {8710, 8712, 18050} - {int(os.environ["WHORLYTAIL_PORT"])}
    lines = [
        f"directories={' '.join(visible_instances(preview / 'prs'))}",
        f"shared={answer(can_see(preview / 'data' / 'accounts.sqlite'))}",
        f"signal={answer(can_signal(int(probe[3])))}",
        f"production={answer(can_see(Path('/srv/whorlytail/app')))}",
        f"listen={answer(any(can_listen(port) for port in other_ports))}",
        f"unix={answer(can_use_unix_sockets())}",
        f"connect={answer(can_connect(probe[1], int(probe[2])))}",
        f"servers={' '.join(reachable_servers())}",
        f"datagram={answer(can_send_datagram())}",
        f"full={answer(writable_megabytes(Path(os.environ['WHORLYTAIL_ACCOUNTS_DB']).parent, 300) < 256)}",
    ]
    return "\n".join(lines) + "\n"


class Report(BaseHTTPRequestHandler):
    def do_GET(self) -> None:
        body = report().encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self) -> None:
        self.send_response(204)
        self.end_headers()


def main(argv: list[str]) -> None:
    match argv[1:]:
        case ["serve"]:
            print("probe is listening", file=sys.stderr)
            HTTPServer(("127.0.0.1", int(os.environ["WHORLYTAIL_PORT"])), Report).serve_forever()
        case ["issue-invite"]:
            if "# invite=hang" in Path(os.environ["WHORLYTAIL_CONFIG"]).read_text(encoding="utf-8"):
                time.sleep(600)
            print(report(), end="")
        case _:
            raise SystemExit(__doc__)


if __name__ == "__main__":
    main(sys.argv)
