#!/usr/bin/env python3
"""Unit checks; --netns exercises real packets in an isolated network namespace."""

import importlib.util
import io
import json
import re
from pathlib import Path
import socket
import subprocess
import sys
import unittest
from unittest.mock import patch

sys.dont_write_bytecode = True
spec = importlib.util.spec_from_file_location("block", Path(__file__).with_name("as202412.py"))
block = importlib.util.module_from_spec(spec)
spec.loader.exec_module(block)


class ValidationTests(unittest.TestCase):
    def test_valid_prefixes_and_deduplication(self):
        self.assertEqual(block.validate(["94.154.46.0/24"] * 2), ["94.154.46.0/24"])
        self.assertEqual(block.validate(["2606:4700::/32"]), ["2606:4700::/32"])

    def test_invalid_scope_or_protected_address(self):
        for values in ([], ["0.0.0.0/0"], ["::/0"], ["10.0.0.0/8"],
                       ["94.154.46.1/24"], ["127.0.0.0/8"], ["invalid"],
                       ["8.0.0.0/16", "9.0.0.0/16"]):
            with self.assertRaises(ValueError):
                block.validate(values)
        with self.assertRaises(ValueError):
            block.validate(["94.154.46.0/24"], ["94.154.46.246"])

    def test_ripe_failure_never_applies_rules(self):
        with patch.object(block.urllib.request, "urlopen", side_effect=OSError("offline")), \
                patch.object(block, "apply") as apply:
            with self.assertRaises(OSError):
                block.fetch([])
            apply.assert_not_called()

    def test_ripe_snapshot_validation(self):
        data = {"resource": "202412", "query_time": block.dt.datetime.now(block.dt.timezone.utc).isoformat(),
                "prefixes": {"v4": {"originating": ["94.154.46.0/24"]}, "v6": {"originating": []}},
                "counts": {"v4": {"originating": 1}, "v6": {"originating": 0}}}

        def fetch_with(value):
            response = io.StringIO(json.dumps({"status": "ok", "data": value}))
            with patch.object(block.urllib.request, "urlopen", return_value=response):
                return block.fetch([])

        self.assertEqual(fetch_with(data)["prefixes"], ["94.154.46.0/24"])
        for field, value in (("resource", "8075"), ("query_time", "2000-01-01T00:00:00"),
                             ("query_time", "2099-01-01T00:00:00"),
                             ("counts", {"v4": {"originating": 2}, "v6": {"originating": 0}})):
            with self.assertRaises(ValueError):
                fetch_with({**data, field: value})


def integration():
    block.command("ip", "link", "set", "lo", "up")
    block.command("ip", "addr", "add", "94.154.46.246/32", "dev", "lo")
    # Foreign rules must survive all apply/update/remove operations.
    for tool in block.TOOLS:
        block.command(tool, "-t", "raw", "-A", "PREROUTING", "-s",
                      "192.0.2.0/24" if tool == "iptables" else "2001:db8::/32", "-j", "RETURN")
    originals = {tool: block.command(tool + "-save").stdout for tool in block.TOOLS}
    prefixes = ["94.154.46.0/24"]
    block.apply(prefixes)
    block.apply(prefixes)
    for tool in block.TOOLS:
        rules = block.command(tool, "-t", "raw", "-S", "PREROUTING").stdout
        assert rules.count("-j " + block.CHAIN) == 1, "Duplicate hook"
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as server:
        server.bind(("127.0.0.1", 0))
        server.settimeout(0.3)
        for source, blocked in (("94.154.46.246", True), ("127.0.0.1", False)):
            with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as client:
                client.bind((source, 0))
                client.sendto(b"firewall-probe", server.getsockname())
                try:
                    payload = server.recv(100)
                except socket.timeout:
                    assert blocked, "Unrelated source was blocked"
                else:
                    assert not blocked and payload == b"firewall-probe", "ASN packet was not blocked"
    before = {tool: block.snapshot(tool) for tool in block.TOOLS}
    original_restore = block.restore
    failed = False

    def fail_once(tool, rules, hook):
        nonlocal failed
        if tool == "ip6tables" and not failed:
            failed = True
            raise RuntimeError("Simulated IPv6 restore failure")
        return original_restore(tool, rules, hook)

    with patch.object(block, "restore", side_effect=fail_once):
        try:
            block.apply(["94.154.40.0/24"])
        except RuntimeError:
            pass
        else:
            raise AssertionError("Expected restore failure")
    assert before == {tool: block.snapshot(tool) for tool in block.TOOLS}, "Rollback changed previous rules"
    block.apply(["94.154.40.0/24"])
    assert "94.154.46.0/24" not in str(block.snapshot("iptables")), "Withdrawn prefix retained"
    for tool in block.TOOLS:
        block.restore(tool, None, False)
        block.restore(tool, None, False)
        # iptables-save may include varying timestamp comments.
        clean = lambda text: [re.sub(r"\[\d+:\d+\]", "[0:0]", line)
                              for line in text.splitlines() if not line.startswith("#")]
        assert clean(block.command(tool + "-save").stdout) == clean(originals[tool])
    print("Network namespace: blocked packets, allowed control, idempotence, prefix replacement, rollback and foreign-rule preservation OK")


if __name__ == "__main__":
    result = unittest.TextTestRunner().run(unittest.defaultTestLoader.loadTestsFromTestCase(ValidationTests))
    if not result.wasSuccessful():
        sys.exit(1)
    if "--netns" in sys.argv:
        integration()
