#!/usr/bin/env python3
"""Maintain an inbound AS202412 block before UFW and Docker DNAT (no dependencies)."""

import argparse
import datetime as dt
import fcntl
import ipaddress
import json
import os
from pathlib import Path
import subprocess
import urllib.request

CHAIN = "WAI-AS202412"
SOURCE = "https://stat.ripe.net/data/ris-prefixes/data.json?resource=AS202412&list_prefixes=true&types=o"
TOOLS = ("iptables", "ip6tables")


def command(*args, **kwargs):
    return subprocess.run(args, text=True, capture_output=True, check=True, **kwargs)


def validate(prefixes, protected=()):
    nets = sorted({ipaddress.ip_network(value, strict=True) for value in prefixes},
                  key=lambda net: (net.version, int(net.network_address), net.prefixlen))
    if not 1 <= len(nets) <= 256:
        raise ValueError("Empty or unexpectedly large prefix list; retaining previous rules")
    for net in nets:
        if (not net.network_address.is_global or not net.broadcast_address.is_global
                or net.prefixlen < (16 if net.version == 4 else 32)):
            raise ValueError(f"Unsafe network: {net}")
        if any(ipaddress.ip_address(address) in net for address in protected):
            raise ValueError(f"Protected address overlaps {net}")
    if sum(net.num_addresses for net in nets if net.version == 4) > 65536:
        raise ValueError("Unexpected IPv4 scope; operator review required")
    return [str(net) for net in nets]


def fetch(protected):
    with urllib.request.urlopen(SOURCE, timeout=30) as response:
        payload = json.load(response)
    if payload.get("status") != "ok":
        raise ValueError("RIPE request unsuccessful")
    data = payload["data"]
    if str(data["resource"]) not in ("202412", "AS202412"):
        raise ValueError("Unexpected ASN in RIPE response")
    snapshot = dt.datetime.fromisoformat(data["query_time"]).replace(tzinfo=dt.timezone.utc)
    age = dt.datetime.now(dt.timezone.utc) - snapshot
    if not dt.timedelta(hours=-1) <= age <= dt.timedelta(hours=36):
        raise ValueError("RIPE snapshot is stale or future-dated")
    prefixes = []
    for family in ("v4", "v6"):
        values = data["prefixes"][family]["originating"]
        if len(values) != data["counts"][family]["originating"]:
            raise ValueError("Incomplete RIPE prefix list")
        if any(ipaddress.ip_network(value).version != int(family[1]) for value in values):
            raise ValueError("RIPE address family mismatch")
        prefixes.extend(values)
    return {"asn": 202412, "source": SOURCE, "query_time": data["query_time"],
            "refreshed_at": dt.datetime.now(dt.timezone.utc).isoformat(),
            "protected_ips": sorted(set(protected)), "prefixes": validate(prefixes, protected)}


def local_addresses():
    return [address["local"] for link in json.loads(command("ip", "-j", "address").stdout)
            for address in link.get("addr_info", [])]


def snapshot(tool):
    result = subprocess.run([tool, "-w", "5", "-t", "raw", "-S", CHAIN],
                            text=True, capture_output=True)
    if result.returncode and result.returncode != 1:
        raise RuntimeError(result.stderr)
    rules = result.stdout.splitlines()[1:] if result.returncode == 0 else None
    hook = subprocess.run([tool, "-w", "5", "-t", "raw", "-C", "PREROUTING", "-j", CHAIN],
                          capture_output=True).returncode == 0
    return rules, hook


def restore(tool, rules, hook):
    current, attached = snapshot(tool)
    lines = ["*raw"]
    if rules is not None:
        lines.extend([f":{CHAIN} - [0:0]", f"-F {CHAIN}", *rules])
    if attached and not hook:
        lines.append(f"-D PREROUTING -j {CHAIN}")
    elif hook and not attached:
        lines.append(f"-I PREROUTING 1 -j {CHAIN}")
    if rules is None and current is not None:
        lines.extend([f"-F {CHAIN}", f"-X {CHAIN}"])
    lines.append("COMMIT")
    command(tool + "-restore", "--wait", "5", "--noflush", input="\n".join(lines) + "\n")


def apply(prefixes):
    previous = {tool: snapshot(tool) for tool in TOOLS}
    try:
        for tool in TOOLS:
            family = 4 if tool == "iptables" else 6
            rules = [f"-A {CHAIN} -s {net} -j DROP" for net in prefixes
                     if ipaddress.ip_network(net).version == family]
            restore(tool, rules, True)
    except Exception:
        for tool in TOOLS:
            restore(tool, *previous[tool])
        raise
    return previous


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("refresh", "apply", "remove"))
    parser.add_argument("--state", type=Path, default=Path("/var/lib/wai-firewall/as202412.json"))
    parser.add_argument("--protect-ip", action="append", default=[])
    args = parser.parse_args()
    if os.geteuid() != 0:
        parser.error("Run as root")
    os.umask(0o077)
    with open("/run/lock/wai-as202412.lock", "w") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        if args.action == "remove":
            for tool in TOOLS:
                restore(tool, None, False)
            print("Removed only the AS202412 chains and hooks")
            return
        old = json.loads(args.state.read_text()) if args.state.exists() else None
        protected = sorted(set((old or {}).get("protected_ips", []) + args.protect_ip))
        guards = protected + local_addresses()
        if args.action == "refresh":
            state = fetch(protected)
        else:
            if old is None or old.get("asn") != 202412:
                raise ValueError("No valid cached AS202412 snapshot")
            state = old
        prefixes = validate(state["prefixes"], guards)
        args.state.parent.mkdir(parents=True, exist_ok=True)
        pending = args.state.with_suffix(".pending")
        if args.action == "refresh":
            pending.write_text(json.dumps(state, indent=2) + "\n")
        previous = apply(prefixes)
        if args.action == "refresh":
            try:
                os.replace(pending, args.state)
            except Exception:
                for tool in TOOLS:
                    restore(tool, *previous[tool])
                raise
        counts = {v: sum(ipaddress.ip_network(net).version == v for net in prefixes) for v in (4, 6)}
        print(f"AS202412 blocked inbound: IPv4={counts[4]}, IPv6={counts[6]}; RIPE snapshot={state['query_time']}")


if __name__ == "__main__":
    main()
