#!/usr/bin/env python3
"""Add an idempotent, persistent Caddy logger; read stdin and render to stdout."""

import re
import sys

BEGIN = "# BEGIN WAI LOG RETENTION"
END = "# END WAI LOG RETENTION"
LOGGER = """  # BEGIN WAI LOG RETENTION
  log wai_retained {
    output file /data/logs/caddy.json {
      mode 0600
      roll_size 10MiB
      # Caddy 2.10.2 maps 0 to ten backups; -1 disables the count limit.
      roll_keep -1
      roll_keep_for 744h
    }
    format json
    level INFO
  }
  # END WAI LOG RETENTION
"""


def render(source):
    lines = []
    inside = False
    seen = False
    for line in source.splitlines(keepends=True):
        if line.strip() == BEGIN:
            if inside or seen:
                raise ValueError("Duplicate log retention block")
            inside = seen = True
        elif line.strip() == END:
            if not inside:
                raise ValueError("Unmatched log retention end marker")
            inside = False
        elif not inside:
            lines.append(line)
    if inside:
        raise ValueError("Unclosed log retention block")
    if any(re.match(r"\s*log\s+wai_retained(?:\s|$)", line) for line in lines):
        raise ValueError("Unmanaged wai_retained logger already exists")
    for index, line in enumerate(lines):
        active = line.split("#", 1)[0].strip()
        if not active:
            continue
        if active == "{":
            lines.insert(index + 1, LOGGER)
        elif active.startswith("{"):
            raise ValueError("Global options opening brace must be on its own line")
        else:
            lines.insert(index, "{\n" + LOGGER + "}\n\n")
        return "".join(lines)
    return "".join(lines) + "{\n" + LOGGER + "}\n"


if __name__ == "__main__":
    try:
        result = render(sys.stdin.read())
    except ValueError as error:
        sys.exit(str(error))
    sys.stdout.write(result)
