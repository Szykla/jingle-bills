"""Hash-chained, append-only receipts. Each line carries the sha256 of the previous line,
so verify.py can tell if any line was edited, removed or reordered."""
import json
from pathlib import Path

from canonical import canonical, sha256_hex

GENESIS = "0" * 64


def append(path: Path, record: dict) -> dict:
    prev = GENESIS
    if path.exists():
        lines = path.read_text(encoding="utf-8").splitlines()
        if lines:
            prev = sha256_hex(lines[-1].encode("utf-8"))
    entry = dict(record, prev=prev)
    line = canonical(entry).decode("utf-8")
    with path.open("a", encoding="utf-8") as f:
        f.write(line + "\n")
    # The head file pins the last line, which no later line points at yet.
    head(path).write_text(sha256_hex(line.encode("utf-8")) + "\n", encoding="utf-8")
    return entry


def head(path: Path) -> Path:
    return path.with_name(path.name + ".head")


def check(path: Path) -> tuple[bool, str]:
    prev = GENESIS
    for n, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
        try:
            entry = json.loads(line)
        except ValueError:
            return False, f"line {n}: not JSON"
        if entry.get("prev") != prev:
            return False, f"line {n}: chain broken"
        if canonical(entry).decode("utf-8") != line:
            return False, f"line {n}: not canonical"
        prev = sha256_hex(line.encode("utf-8"))
    h = head(path)
    pinned = h.read_text(encoding="utf-8").strip() if h.exists() else GENESIS
    if pinned != prev:
        return False, "last line does not match the head file"
    return True, "ok"
