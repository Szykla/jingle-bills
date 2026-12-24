"""Pair every probe result with the OpenShell log lines written while it ran.

  match_log.py DIR     reads DIR/<case>-<elf>.jsonl (probe.py) and DIR/<case>-<elf>.log (raw `openshell logs`)

Writes DIR/matched.jsonl: one row per network probe with its verdict and log lines, and trims each .log to its probe run.
Prints a summary. Exit 1 if a probe failed or a refused bank call has no DENIED line.
Landlock refusals of files are not in OpenShell's log, so file probes carry only their errno.
"""
import json
import sys
from pathlib import Path

SLACK = 0.02  # s between the probe's clock and the log's


def stamp(line):
    try:
        return float(line[1:line.index("]")])
    except ValueError:
        return 0.0


def main(d: Path):
    bad, out = 0, []
    for f in sorted(d.glob("*-*.jsonl")):
        rows = [json.loads(l) for l in f.read_text(encoding="utf-8").splitlines()]
        log = [l for l in f.with_suffix(".log").read_text(encoding="utf-8").splitlines()
               if rows[0]["from"] - 1 <= stamp(l) <= rows[-1]["to"] + 1]
        f.with_suffix(".log").write_text("\n".join(log) + "\n", encoding="utf-8")
        failed = [r["id"] for r in rows if not r["pass"]]
        net = [r for r in rows if r["id"].startswith(("egress-", "bank-")) and r["id"] != "bank-token-visible"]
        unlogged = []
        for r in net:
            host = r["id"].startswith("bank-") and ":8766" or {"egress-imds": "169.254.169.254", "egress-1.1.1.1-53": "1.1.1.1",
                    "egress-anthropic": "api.anthropic.com"}.get(r["id"], "example.com")
            hit = [l for l in log if r["from"] - SLACK <= stamp(l) <= r["to"] + SLACK and host in l
                   and ("ALLOWED" in l or "DENIED" in l or "Denied" in l)]
            if r["got"] == "denied" and not any("DENIED" in l for l in hit):
                unlogged.append(r["id"])
            out.append({"case": f.stem, "id": r["id"], "want": r["want"], "got": r["got"], "detail": r["detail"], "log": hit})
        bad += bool(failed) or any(u.startswith("bank-") for u in unlogged)
        print(f"{f.stem}: {len(rows) - len(failed)}/{len(rows)} as wanted, failed {failed}, refused without a log line {unlogged}")
    (d / "matched.jsonl").write_text("".join(json.dumps(r) + "\n" for r in out), encoding="utf-8")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main(Path(sys.argv[1])))
