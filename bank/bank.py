"""North Pole Bank: the mock bank the Courier elf pays into.

PUT /v1/payments/<sha256>  body = intent JSON. Pays only if sha256(canonical(body)) equals the path,
                           so an open door for one hash can't carry a different payment.
                           Idempotent: the same hash again returns the same receipt and pays nothing.
GET /v1/payments/<sha256>  the receipt, or 404.
GET /health                200.
Every request needs `Authorization: Bearer <BANK_TOKEN>`. The token reaches the bank only through
OpenShell's credential injection; the sandbox holds a placeholder.

Ledger: append-only JSONL (BANK_LEDGER, default bank-ledger.jsonl), read by verify.py.
Standard library only.
"""
import hmac
import json
import os
import re
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "belt"))
from canonical import canonical, sha256_hex, account_ok  # noqa: E402

PATH_RE = re.compile(r"^/v1/payments/([0-9a-f]{64})$")
MAX_BODY = 4096


class Bank:
    def __init__(self, token: str, ledger: Path):
        self.token = token
        self.ledger = ledger
        self.receipts = {}
        self.lock = threading.Lock()  # two PUTs at once: one books, the other gets its receipt
        if ledger.exists():
            for line in ledger.read_text(encoding="utf-8").splitlines():
                r = json.loads(line)
                self.receipts[r["intent_sha256"]] = r

    def authorized(self, header: str) -> bool:
        return bool(self.token) and hmac.compare_digest(header or "", f"Bearer {self.token}")

    def pay(self, sha: str, raw: bytes):
        with self.lock:
            return self._pay(sha, raw)

    def _pay(self, sha: str, raw: bytes):
        if sha in self.receipts:
            return 200, self.receipts[sha]
        try:
            intent = json.loads(raw)
        except (ValueError, UnicodeDecodeError):
            return 400, {"error": "body is not JSON"}
        if not isinstance(intent, dict):
            return 400, {"error": "body is not an object"}
        if sha256_hex(canonical(intent)) != sha:
            return 422, {"error": "body digest does not match the path"}
        if not account_ok(str(intent.get("account", ""))):
            return 422, {"error": "invalid account"}
        amount = intent.get("amount_minor")
        if not isinstance(amount, int) or amount <= 0:
            return 422, {"error": "invalid amount"}
        receipt = {
            "receipt_id": "rcpt_" + sha[:12],
            "intent_sha256": sha,
            "account": intent["account"],
            "amount_minor": amount,
            "currency": intent.get("currency"),
            "booked_at": int(time.time()),
        }
        with self.ledger.open("a", encoding="utf-8") as f:
            f.write(json.dumps(receipt, sort_keys=True) + "\n")
        self.receipts[sha] = receipt
        return 201, receipt


def make_handler(bank: Bank):
    class Handler(BaseHTTPRequestHandler):
        def _send(self, code, obj):
            body = json.dumps(obj).encode()
            self.send_response(code)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):
            if self.path == "/health":
                return self._send(200, {"ok": True})
            if not bank.authorized(self.headers.get("Authorization")):
                return self._send(401, {"error": "unauthorized"})
            m = PATH_RE.match(self.path)
            if not m:
                return self._send(404, {"error": "not found"})
            r = bank.receipts.get(m.group(1))
            return self._send(200, r) if r else self._send(404, {"error": "no such payment"})

        def do_PUT(self):
            if not bank.authorized(self.headers.get("Authorization")):
                return self._send(401, {"error": "unauthorized"})
            m = PATH_RE.match(self.path)
            if not m:
                return self._send(404, {"error": "not found"})
            n = int(self.headers.get("Content-Length") or 0)
            if n <= 0 or n > MAX_BODY:
                return self._send(413 if n > MAX_BODY else 400, {"error": "bad body length"})
            return self._send(*bank.pay(m.group(1), self.rfile.read(n)))

        def log_message(self, fmt, *args):
            sys.stderr.write("bank: " + fmt % args + "\n")

    return Handler


def main():
    token = os.environ.get("BANK_TOKEN", "")
    if not token:
        sys.exit("BANK_TOKEN is not set")
    host = os.environ.get("BANK_HOST", "0.0.0.0")
    port = int(os.environ.get("BANK_PORT", "8765"))
    bank = Bank(token, Path(os.environ.get("BANK_LEDGER", "bank-ledger.jsonl")))
    ThreadingHTTPServer((host, port), make_handler(bank)).serve_forever()


if __name__ == "__main__":
    main()
