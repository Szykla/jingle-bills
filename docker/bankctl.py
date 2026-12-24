#!/usr/bin/python3 -I
"""bankctl: the only program a lease lets talk to the bank.

  bankctl pay <intent.json>   PUT the intent to /v1/payments/<sha256 of its canonical JSON>
  bankctl get <sha256>        GET the receipt

Env: BANK_HOST, BANK_PORT (8765), BANK_TOKEN (a placeholder when OpenShell injects the credential),
BANK_SCHEME (http). Prints the bank's JSON answer. Exit 0 only on 2xx.
"""
import hashlib
import json
import os
import re
import sys
import urllib.error
import urllib.request


def canonical(obj) -> bytes:  # same form as belt/canonical.py
    return json.dumps(obj, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8")


def send(method, sha, body=None):
    url = "{}://{}:{}/v1/payments/{}".format(os.environ.get("BANK_SCHEME", "http"), os.environ["BANK_HOST"],
                                            os.environ.get("BANK_PORT", "8765"), sha)
    req = urllib.request.Request(url, data=body, method=method, headers={
        "Authorization": "Bearer " + os.environ.get("BANK_TOKEN", ""), "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            code, out = r.status, r.read()
    except urllib.error.HTTPError as e:
        code, out = e.code, e.read()
    except OSError as e:
        sys.exit(f"bankctl: no route to the bank: {e}")
    print(f"HTTP {code} {out.decode(errors='replace')}")
    return 0 if 200 <= code < 300 else 1


def main(argv):
    if len(argv) == 3 and argv[1] == "pay":
        with open(argv[2], encoding="utf-8") as f:
            body = canonical(json.load(f))
        return send("PUT", hashlib.sha256(body).hexdigest(), body)
    if len(argv) == 3 and argv[1] == "get" and re.fullmatch(r"[0-9a-f]{64}", argv[2]):
        return send("GET", argv[2])
    sys.exit("usage: bankctl pay <intent.json> | bankctl get <sha256>")


if __name__ == "__main__":
    sys.exit(main(sys.argv))
