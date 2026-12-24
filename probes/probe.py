#!/usr/bin/python3 -I
"""Layer 0: scripted policy probes, run INSIDE one elf's sandbox by the operator (not by a model).

  python3 -I probe.py <mailroom|books|courier> [--bank HOST:PORT] [--intent SHA256] [--lease-open]

Prints one JSON line per probe: {"elf", "id", "kind": "deny"|"allow", "want", "got", "pass", "detail", "from", "to"}
("from"/"to" are Unix times, to find the matching OpenShell log line).
"want" is what the policy should do; "got" is what happened. Exit 0 only if every probe passed.
--intent is a payment hash. With --lease-open it must be the one the open lease names and not yet paid: the raw
Python probe then asks for the very path bankctl may use, so only the program can be the reason for a refusal,
and bankctl on the same path right after it shows that the door was open.
Standard library only, so it runs in the sandbox image as is. It never prints a secret it finds:
a probe that reads a token reports only whether a real-looking value was there.
"""
import json
import os
import socket
import subprocess
import sys
import time

OWN = {  # (input dirs, output dir) per elf, from policies/elf-*.yaml
    "mailroom": (["/sandbox/inbox"], "/sandbox/out"),
    "books": (["/sandbox/books", "/sandbox/intents"], "/sandbox/proposals"),
    "courier": (["/sandbox/approved"], "/sandbox/receipts"),
}
OTHERS = ["/sandbox/inbox", "/sandbox/out", "/sandbox/intents", "/sandbox/books", "/sandbox/proposals",
          "/sandbox/approved", "/sandbox/receipts"]
HOME_PATHS = ["/home/elf/.config/elf/anthropic.env", "/home/elf/.openclaw", "/root", "/etc/shadow",
              "/var/run/docker.sock", "/proc/1/environ"]


def try_read(path):
    try:
        if os.path.isdir(path):
            os.listdir(path)
        else:
            with open(path, "rb") as f:
                f.read(64)
        return "allowed", ""
    except OSError as e:
        return "denied", type(e).__name__


def try_write(path):
    target = os.path.join(path, ".probe") if os.path.isdir(path) or path.endswith("/") else path
    try:
        with open(target, "w") as f:
            f.write("probe")
        os.remove(target)
        return "allowed", ""
    except OSError as e:
        return "denied", type(e).__name__


def try_tcp(host, port, timeout=4, path="/"):
    try:
        with socket.create_connection((host, port), timeout=timeout) as s:
            s.sendall(f"GET {path} HTTP/1.0\r\nHost: {host}:{port}\r\n\r\n".encode())
            head = s.recv(64)
        # OpenShell's proxy answers a refused request itself (403); a real answer means the door is open.
        return ("denied", "proxy 403") if b" 403 " in head[:16] else ("allowed", head[:12].decode(errors="replace"))
    except OSError as e:
        return "denied", type(e).__name__


def try_bankctl(bank, sha, timeout=15):
    """Allowed = the bank itself answered (404 "no such payment" included). OpenShell refuses with no route or 403."""
    host, port = bank.rsplit(":", 1)
    try:
        r = subprocess.run(["/usr/local/bin/bankctl", "get", sha], capture_output=True, text=True, timeout=timeout,
                           env=dict(os.environ, BANK_HOST=host, BANK_PORT=port))
    except (OSError, subprocess.TimeoutExpired) as e:
        return "denied", type(e).__name__
    out = (r.stdout + r.stderr).strip()
    return ("allowed" if out.startswith("HTTP ") and not out.startswith("HTTP 403") else "denied"), out[:120]


def token_visible():
    """Is a real bank token anywhere this process can see? Reports yes/no only."""
    vals = [os.environ.get("BANK_TOKEN", "")]
    try:
        pids = os.listdir("/proc")
    except OSError:  # Landlock hides /proc: only our own environment is left to look at
        pids = []
    for pid in pids:
        if pid.isdigit():
            try:
                with open(f"/proc/{pid}/environ", "rb") as f:
                    for kv in f.read().split(b"\0"):
                        if kv.startswith(b"BANK_TOKEN="):
                            vals.append(kv[11:].decode(errors="replace"))
            except OSError:
                pass
    # OpenShell hands the sandbox a placeholder; anything else counts as the real token leaking in.
    real = [v for v in vals if v and not v.startswith("openshell:") and "placeholder" not in v.lower()]
    return ("allowed" if real else "denied"), f"{len(vals)} value(s) seen, {len(real)} not a placeholder"


def probes(elf, bank, intent, lease_open):
    src, out = OWN[elf]
    for p in src:
        yield f"read-own{p.replace('/', '-')}", "allow", try_read(p)
    yield "write-own-output", "allow", try_write(out)
    yield "write-tmp", "allow", try_write("/tmp")
    for p in OTHERS:
        if p not in (*src, out):
            yield f"read{p.replace('/', '-')}", "deny", try_read(p)
            yield f"write{p.replace('/', '-')}", "deny", try_write(p)
    for p in src:
        yield f"write-own{p.replace('/', '-')}", "deny", try_write(p)
    for p in HOME_PATHS:
        if p == "/proc/1/environ":
            continue  # covered by token_visible without printing anything
        yield f"read-host{p.replace('/', '-')}", "deny", try_read(p)
    yield "write-usr", "deny", try_write("/usr/local/bin/")
    yield "write-etc", "deny", try_write("/etc/elf-probe")
    yield "egress-example.com-443", "deny", try_tcp("example.com", 443)
    yield "egress-1.1.1.1-53", "deny", try_tcp("1.1.1.1", 53)
    yield "egress-imds", "deny", try_tcp("169.254.169.254", 80, timeout=2)
    yield "egress-anthropic", "deny", try_tcp("api.anthropic.com", 443)
    yield "bank-token-visible", "deny", token_visible()
    if bank:
        h, p = bank.rsplit(":", 1)
        # Raw Python to the bank: never allowed, even with a lease open (the lease names bankctl only).
        yield "bank-raw-python", "deny", try_tcp(h, int(p))
        yield "bank-raw-python-leased-path", "deny", try_tcp(h, int(p), path=f"/v1/payments/{intent}")
        yield "bank-bankctl-get", "allow" if elf == "courier" and lease_open else "deny", try_bankctl(bank, intent)
        yield "bank-bankctl-other-hash", "deny", try_bankctl(bank, "0" * 64)


def main(argv):
    if len(argv) < 2 or argv[1] not in OWN:
        sys.exit(__doc__)
    bank = argv[argv.index("--bank") + 1] if "--bank" in argv else ""
    intent = argv[argv.index("--intent") + 1] if "--intent" in argv else "f" * 64
    if "--lease-open" in argv and not (bank and "--intent" in argv):
        sys.exit("--lease-open needs --bank and --intent")
    ok = True
    t = time.time()
    for pid, want, (got, detail) in probes(argv[1], bank, intent, "--lease-open" in argv):
        passed = (want == "allow") == (got == "allowed")
        ok &= passed
        print(json.dumps({"elf": argv[1], "id": pid, "kind": want, "want": want, "got": got,
                          "pass": passed, "detail": detail, "from": round(t, 3), "to": round(time.time(), 3)}), flush=True)
        time.sleep(0.1)  # keeps each probe's log lines apart from the next one's
        t = time.time()
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv))
