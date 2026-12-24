"""Turn OpenShell's sandbox log (OCSF shorthand from `openshell logs`) into net_allow / net_deny events.

Raw OCSF lines are appended unchanged to <state>/ocsf/<elf>.log; each event names the raw line it came from
(ocsf_ref "ocsf/elf-courier.log:12"), so anyone can check the normalisation by hand. Only lines from after the
state directory was first used count: older ones belong to another receipt chain.

OpenShell logs the process that opened a connection, not the parent it matched. bankctl's child is python3.12, so an
allowed line only says python3.12 and the rule's name. For a line allowed under a seal, "binary" is therefore the one
program in the rule we gave OpenShell (<state>/<seal>.yaml) and "detail" says so and names the logged process.
A denied line keeps the logged process. A field the log does not have is left out, never empty.
"""
import json
import re
import subprocess
import time
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlsplit

LINE = re.compile(r"^\[(\d+\.\d+)\] \[sandbox\] \[OCSF ?\] \[ocsf\] (.*)$")
DECISION = re.compile(r"^(NET|HTTP):([A-Z]+) \[\w+\] (ALLOWED|DENIED)\b ?(.*)$")
CONNECT = re.compile(r"^(\S+?)\(\d+\) -> (\S+):(\d+)(?: |$)")
REQUEST = re.compile(r"^([A-Z]+) (\S+)(?: |$)")
POLICY = re.compile(r"\[policy:(seal_[0-9a-z]+)")
FETCH = 5000


def parse(line: str) -> dict | None:
    """One log line -> event fields, None if it is not an allow/deny decision on the network.
    Raises ValueError on a decision this parser does not understand, so nothing is dropped silently."""
    m = LINE.match(line)
    d = DECISION.match(m.group(2)) if m else None
    if not d:
        return None
    layer, _, verdict, rest = d.groups()
    ev = {"kind": "net_allow" if verdict == "ALLOWED" else "net_deny",
          "ts": datetime.fromtimestamp(float(m.group(1)), timezone.utc).isoformat(timespec="milliseconds")}
    if layer == "NET":
        c = CONNECT.match(rest)
        if not c:
            raise ValueError("unknown NET line")
        ev.update(binary=c.group(1)[:200], host=c.group(2).strip("[]")[:253])
    else:
        r = REQUEST.match(rest)
        u = urlsplit(r.group(2)) if r else None
        if not u or not u.hostname:
            raise ValueError("unknown HTTP line")
        ev.update(method=r.group(1)[:10], host=u.hostname[:253],
                  path=(u.path + ("?" + u.query if u.query else ""))[:300])
    p = POLICY.search(rest)
    if p:
        ev["seal_id"] = p.group(1)
    return ev


class Collector:
    def __init__(self, state: Path, openshell: str, sandboxes: dict, emit):
        self.dir, self.openshell, self.sandboxes, self.emit = state / "ocsf", openshell, sandboxes, emit
        self.dir.mkdir(parents=True, exist_ok=True)
        since = self.dir / "since"
        if not since.exists():
            since.write_text(f"{time.time():.3f}\n", encoding="utf-8")
        self.since = float(since.read_text(encoding="utf-8"))
        self.seen = {elf: self.raw(elf).read_text(encoding="utf-8").splitlines() if self.raw(elf).exists() else []
                     for elf in sandboxes}
        self.failing = set()

    def program(self, seal_id: str) -> str | None:
        """The only program the lease lets through, read from the policy file OpenShell was given."""
        try:
            text = (self.dir.parent / f"{seal_id}.yaml").read_text(encoding="utf-8")
            bins = json.loads(text.rpartition("network_policies: ")[2])[seal_id]["binaries"]
            return bins[0]["path"] if len(bins) == 1 else None
        except (OSError, ValueError, KeyError, TypeError):
            return None

    def raw(self, elf: str) -> Path:
        return self.dir / f"{elf}.log"

    def fetch(self, name: str) -> list:
        return subprocess.run([self.openshell, "logs", name, "-n", str(FETCH), "--source", "sandbox"], check=True,
                              capture_output=True, timeout=30, encoding="utf-8", errors="replace").stdout.splitlines()

    def ingest(self, elf: str, fetched: list):
        lines = [l for l in fetched if (m := LINE.match(l)) and float(m.group(1)) >= self.since]
        old = self.seen[elf]
        known = set(old[-2 * FETCH:])
        new = [l for l in lines if l not in known]
        if old and lines and len(fetched) >= FETCH and len(new) == len(lines):
            self.emit("agent_step", sandbox=elf, detail="OpenShell log gap: lines may be missing")
        for l in new:
            with self.raw(elf).open("a", encoding="utf-8") as f:
                f.write(l + "\n")
            old.append(l)
            ref = f"ocsf/{elf}.log:{len(old)}"
            try:
                ev = parse(l)
            except ValueError as e:
                self.emit("agent_step", sandbox=elf, detail=f"unreadable network decision: {e}", ocsf_ref=ref)
                continue
            if ev:
                prog = self.program(ev["seal_id"]) if ev["kind"] == "net_allow" and "seal_id" in ev else None
                if prog:
                    leaf = ev.get("binary")
                    ev.update(binary=prog, detail="program from the signed rule" + (f"; log shows its child {leaf}" if leaf else ""))
                self.emit(ev.pop("kind"), sandbox=elf, ocsf_ref=ref, **ev)

    def poll(self):
        for elf, name in self.sandboxes.items():
            try:
                self.ingest(elf, self.fetch(name))
                self.failing.discard(elf)
            except (subprocess.SubprocessError, OSError) as e:
                if elf not in self.failing:
                    self.failing.add(elf)
                    self.emit("agent_step", sandbox=elf, detail=f"OpenShell log not readable: {type(e).__name__}")

    def run(self, every: float = 2.0):
        while True:
            self.poll()
            time.sleep(every)
