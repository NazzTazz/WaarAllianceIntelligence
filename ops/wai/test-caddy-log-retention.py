#!/usr/bin/env python3
"""Renderer checks and an isolated integration test against the deployed Caddy version."""

import datetime as dt
import gzip
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time
import unittest
import uuid

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("retention", HERE / "render-caddy-log-retention.py")
retention = importlib.util.module_from_spec(spec)
spec.loader.exec_module(retention)


class RendererTests(unittest.TestCase):
    def test_existing_options_and_routes_survive_and_render_is_idempotent(self):
        for original in (
            "# gateway\napi.example.invalid {\n  log\n}\n",
            "# gateway\n{ # options\n  email ops@example.invalid\n}\napi.example.invalid {\n  log\n}\n",
            "# new gateway\n",
        ):
            rendered = retention.render(original)
            self.assertEqual(retention.render(rendered), rendered)
            self.assertIn("log wai_retained", rendered)
            for line in original.splitlines():
                self.assertIn(line, rendered)

    def test_rejects_ambiguous_or_broken_managed_blocks(self):
        for invalid in (
            retention.BEGIN,
            retention.END,
            retention.BEGIN + "\n" + retention.BEGIN,
            retention.LOGGER + retention.LOGGER,
            "{\nlog wai_retained {\n}\n}\n",
            "{ email ops@example.invalid }\n",
        ):
            with self.assertRaises(ValueError):
                retention.render(invalid)


def docker(*args):
    return subprocess.check_output(["docker", *args], text=True, stderr=subprocess.STDOUT)


def eventually(check):
    deadline = time.monotonic() + 20
    while True:
        try:
            check()
            return
        except (AssertionError, subprocess.CalledProcessError, FileNotFoundError):
            if time.monotonic() >= deadline:
                raise
            time.sleep(0.2)


def integration():
    name = "wai-log-retention-test-" + uuid.uuid4().hex[:10]
    with tempfile.TemporaryDirectory(prefix="wai-caddy-logs-") as directory:
        root = Path(directory)
        logs = root / "logs"
        logs.mkdir()
        routes = "\n".join(
            f"http://{host}.example.invalid:8080 {{\n"
            "  log {\n    output stdout\n    format json\n  }\n"
            "  respond /unavailable 503\n  respond /upgrade 426\n  respond 200\n}\n"
            for host in ("api", "sim", "static")
        )
        (root / "Caddyfile").write_text(retention.render("{\n  admin off\n}\n" + routes))
        now = dt.datetime.now(dt.timezone.utc)

        def archive(age):
            timestamp = (now - dt.timedelta(days=age)).strftime("%Y-%m-%dT%H-%M-%S.000")
            path = logs / f"caddy-{timestamp}.json.gz"
            with gzip.open(path, "wt") as stream:
                stream.write('{"fixture":true}\n')
            return path

        recent = [archive(age) for age in range(1, 13)]
        expired = archive(32)
        # A full active file forces an actual rotation at Caddy's first log write.
        active = logs / "caddy.json"
        with active.open("wb") as stream:
            record = b'{"fixture":true}\n'
            size = 10 * 1024 * 1024
            stream.write(record * (size // len(record)))
            stream.write(b" " * (size % len(record)))
        try:
            docker("run", "-d", "--name", name, "--network", "none",
                   "--memory", "128m", "--cpus", "0.5",
                   "--user", f"{os.getuid()}:{os.getgid()}",
                   "-e", "XDG_CONFIG_HOME=/data/config",
                   "-v", f"{root}:/data", "caddy:2.10.2-alpine",
                   "caddy", "run", "--config", "/data/Caddyfile", "--adapter", "caddyfile")

            def request(host="api", path="/retention-check"):
                # wget exits nonzero on 4xx/5xx; we verify their access records instead.
                return subprocess.run([
                    "docker", "exec", name, "wget", "-q", "-O", "/dev/null",
                    "--header", f"Host: {host}.example.invalid",
                    "--header", "Authorization: Bearer retention-test-secret",
                    "--header", "Cookie: session=retention-test-cookie",
                    "http://127.0.0.1:8080" + path,
                ], capture_output=True).returncode

            def ready():
                assert request() == 0

            eventually(ready)
            for host in ("api", "sim", "static"):
                assert request(host) == 0
            request(path="/unavailable")
            request(path="/upgrade")

            def records():
                return [json.loads(line) for line in active.read_text().splitlines() if line.strip()]

            def check_logs():
                rows = records()
                access = [row for row in rows if "request" in row]
                assert {200, 426, 503} <= {row["status"] for row in access}
                assert {"api.example.invalid", "sim.example.invalid", "static.example.invalid"} <= {
                    row["request"]["host"] for row in access}
                assert all(row["request"]["remote_ip"] == "127.0.0.1" for row in access)
                assert all("duration" in row for row in access)
                assert any("request" not in row for row in rows), "Runtime logs missing"
                contents = active.read_text()
                assert "retention-test-secret" not in contents
                assert "retention-test-cookie" not in contents
                assert all(path.exists() for path in recent), "Recent archives deleted by count"
                assert not expired.exists(), "Expired archive retained"
                assert len(list(logs.glob("*.gz"))) >= 13, "Rotation/compression did not finish"
                assert active.stat().st_mode & 0o777 == 0o600

            eventually(check_logs)
            before = active.read_bytes()
            docker("restart", name)
            eventually(ready)
            assert active.read_bytes().startswith(before), "Logs lost on restart"
            eventually(check_logs)
            print("Caddy 2.10.2: access/runtime logs, source IP, 426/503, redaction, gzip, >10 archives, 31-day expiry and restart persistence OK")
        finally:
            subprocess.run(["docker", "rm", "-f", name], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


if __name__ == "__main__":
    result = unittest.TextTestRunner().run(unittest.defaultTestLoader.loadTestsFromTestCase(RendererTests))
    if not result.wasSuccessful():
        sys.exit(1)
    if "--unit-only" not in sys.argv:
        integration()
