"""The Gatekeeper: the only component that changes OpenShell policy.

Two listeners:
- control (127.0.0.1 only): POST /request from the seal plugin on the OpenClaw Gateway host.
  Sandboxes can't reach it: OpenShell never allows loopback, and no elf has a rule for it.
- phone (LAN/https): serves phone/ and /api/pending, /api/seal, /api/decline, /api/enroll. Enrolling only
  files the key under <state>/enroll for the operator; it is trusted once GK_PHONE_PUBKEY names it.

A seal opens a lease (exact method + path per intent, one binary, enforce) with
`openshell policy set <base policy + signed rule>` (`policy update --add-allow` can only extend a rule
that already exists), and the lease is reverted with `openshell policy set <base policy>`
as soon as every intent in it shows in the bank ledger, or when the seal expires.
Every step goes to events.jsonl (for the village and verify.py) and the receipt chain.

Env: GK_STATE (dir), GK_PHONE_PUBKEY (hex), GK_PHONE_ADDR (host:port, default 0.0.0.0:8080),
GK_CTL_PORT (default 8079), BANK_HOST, BANK_PORT, BANK_LEDGER, GK_POLICIES (dir with <sandbox>.yaml),
OPENSHELL (path to the CLI, or "dry" to only log what would run),
GK_SANDBOXES (JSON {"elf-courier": "<OpenShell sandbox name>", ...} for all three elves; OpenClaw picks its own
sandbox names). The OpenShell network log of these sandboxes is copied into events.jsonl (ocsf.py).
"""
import json
import os
import secrets
import subprocess
import sys
import threading
import time
from datetime import date, datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "belt"))
sys.path.insert(0, str(HERE))
import chain  # noqa: E402
from canonical import intent_sha256  # noqa: E402
from cards import build_card  # noqa: E402
from lease import LeaseError, TEMPLATES, diff_sha256, policy_with_lease, render  # noqa: E402
from ocsf import Collector  # noqa: E402
from seal import MAX_TTL, PhoneKey, SealError, check_seal, key_id  # noqa: E402

PHONE_DIR = HERE.parent / "phone"
VILLAGE_DIR = HERE.parent / "village"
TTL = 60
MAX_BODY = 8192
MAX_OFFERS = 20


class Gatekeeper:
    def __init__(self, state: Path, phone_pub: bytes, bank_host: str, bank_port: int, bank_ledger: Path,
                 policies: Path, openshell: str, sandboxes: dict | None = None):
        self.state, self.bank_host, self.bank_port = state, bank_host, bank_port
        self.bank_ledger, self.policies, self.openshell = bank_ledger, policies, openshell
        self.sandboxes = sandboxes or {}
        self.phone = PhoneKey(phone_pub)
        self.pending = {}            # seal_id -> {pending, lease, card}
        self.lock = threading.Lock()
        (state / "intents").mkdir(parents=True, exist_ok=True)
        self.events = state / "events.jsonl"
        self.seq = len(self.events.read_text(encoding="utf-8").splitlines()) if self.events.exists() else 0
        self.receipts = state / "receipts.jsonl"

    # --- events -------------------------------------------------------------------------------
    def emit(self, kind: str, **fields):
        with self.lock:
            ev = {"v": 1, "seq": self.seq, "ts": datetime.now(timezone.utc).isoformat(timespec="milliseconds"),
                  "kind": kind, **{k: v for k, v in fields.items() if v is not None}}  # a log event brings its own ts
            self.seq += 1
            with self.events.open("a", encoding="utf-8") as f:
                f.write(json.dumps(ev, sort_keys=True) + "\n")
        return ev

    # --- facts --------------------------------------------------------------------------------
    def intent(self, sha: str) -> dict:
        p = self.state / "intents" / f"{sha}.json"
        it = json.loads(p.read_text(encoding="utf-8"))
        if intent_sha256(it) != sha:
            raise ValueError("intent file does not match its hash")
        return it

    def book(self) -> dict:
        p = self.state / "books" / "payees.json"
        return json.loads(p.read_text(encoding="utf-8")) if p.exists() else {}

    def paid(self) -> set:
        if not self.bank_ledger.exists():
            return set()
        return {json.loads(l)["intent_sha256"] for l in self.bank_ledger.read_text(encoding="utf-8").splitlines() if l}

    def paid_detail(self, sha: str) -> str:
        for line in self.bank_ledger.read_text(encoding="utf-8").splitlines():
            r = json.loads(line) if line else {}
            if r.get("intent_sha256") == sha:
                return f"${r['amount_minor'] / 100:,.2f}"
        return ""

    def events_after(self, seq: int, limit: int = 500) -> list:
        if not self.events.exists():
            return []
        out = []
        for line in self.events.read_text(encoding="utf-8").splitlines():
            ev = json.loads(line)
            if ev["seq"] > seq:
                out.append(ev)
                if len(out) >= limit:
                    break
        return out

    # --- requests from the seal plugin ----------------------------------------------------------
    def request(self, body: dict) -> dict:
        template = body.get("template")
        shas = body.get("intent_sha256s")
        if template not in TEMPLATES:
            raise LeaseError("unknown template")
        seal_id = "seal_" + secrets.token_hex(6)
        lease = render(template, seal_id, shas, self.bank_host, self.bank_port)
        intents = [self.intent(s) for s in shas]
        pending = {"seal_id": seal_id, "template": template, "sandbox": lease["sandbox"],
                   "intent_sha256s": shas, "policy_diff_sha256": diff_sha256(lease)}
        card = build_card(pending, intents, self.book(), lease, TTL, str(body.get("reason", "")), date.today())
        with self.lock:
            self.pending[seal_id] = {"pending": pending, "lease": lease, "card": card}
        self.emit("seal_requested", sandbox=lease["sandbox"], seal_id=seal_id,
                  detail=f"{len(shas)} intent(s), template {template}")
        return {"seal_id": seal_id, "status": "waiting for Santa"}

    # --- phone ----------------------------------------------------------------------------------
    def cards(self) -> list:
        with self.lock:
            return [p["card"] for p in self.pending.values()]

    def enroll(self, pub_hex: str) -> dict:
        """File a public key a phone offers. The operator compares the code with the one on the phone's screen
        and only then puts the key into GK_PHONE_PUBKEY; nothing here changes who can seal."""
        pub = bytes.fromhex(pub_hex)
        if len(pub) != 32:
            raise ValueError("bad public key")
        kid, d = key_id(pub), self.state / "enroll"
        d.mkdir(exist_ok=True)
        f = d / f"{kid}.json"
        if pub != self.phone.public and not f.exists():
            if len(list(d.iterdir())) >= MAX_OFFERS:
                raise ValueError("too many keys offered")
            f.write_text(json.dumps({"public_key": pub.hex(), "at": int(time.time())}), encoding="utf-8")
            self.emit("agent_step", detail=f"a phone offers key {kid}")
        return {"key_id": kid, "active": pub == self.phone.public}

    def decline(self, seal_id: str):
        with self.lock:
            p = self.pending.pop(seal_id, None)
        if p:
            self.emit("seal_rejected", sandbox=p["lease"]["sandbox"], seal_id=seal_id, detail="declined by Santa")

    def accept(self, seal: dict) -> dict:
        seal_id = (seal.get("grant") or {}).get("seal_id") if isinstance(seal, dict) else None
        with self.lock:
            p = self.pending.get(seal_id)
        if p is None:
            self.emit("seal_rejected", detail="no such pending request")
            raise SealError("no such pending request")
        try:
            grant = check_seal(seal, p["pending"], self.phone)
        except SealError as e:
            self.emit("seal_rejected", sandbox=p["lease"]["sandbox"], seal_id=seal_id, detail=str(e))
            raise
        with self.lock:
            self.pending.pop(seal_id, None)
        chain.append(self.receipts, {"kind": "seal", "seal": seal})
        self.emit("seal_signed", sandbox=grant["sandbox"], seal_id=seal_id)
        self.open_lease(p["lease"], grant)
        return {"ok": True, "seal_id": seal_id}

    # --- OpenShell --------------------------------------------------------------------------------
    def run(self, args: list):
        if self.openshell == "dry":
            self.emit("agent_step", detail="dry: openshell " + " ".join(args)[:280])
            return
        subprocess.run([self.openshell, *args], check=True, capture_output=True, timeout=60)

    def set_policy(self, sandbox: str, policy: Path):
        self.run(["policy", "set", self.sandboxes.get(sandbox, sandbox), "--policy", str(policy), "--wait"])

    def open_lease(self, lease: dict, grant: dict):
        sb, name = lease["sandbox"], lease["rule_name"]
        ep = lease["network_policies"][name]["endpoints"][0]
        opened = self.state / f"{name}.yaml"
        opened.write_text(policy_with_lease((self.policies / f"{sb}.yaml").read_text(encoding="utf-8"), lease),
                          encoding="utf-8")
        self.set_policy(sb, opened)
        chain.append(self.receipts, {"kind": "lease_open", "seal_id": name, "sandbox": sb,
                                     "rules": ep["rules"], "at": int(time.time())})
        self.emit("lease_open", sandbox=sb, seal_id=name, host=ep["host"], detail=f"{len(ep['rules'])} rule(s)")
        threading.Thread(target=self.watch_lease, args=(lease, grant), daemon=True).start()

    def watch_lease(self, lease: dict, grant: dict):
        want, seen = set(grant["intent_sha256s"]), set()
        while time.time() < grant["expires_at"] and not want <= seen:
            for sha in sorted((want & self.paid()) - seen):
                seen.add(sha)
                self.emit("payment", sandbox=lease["sandbox"], seal_id=lease["rule_name"], intent_sha256=sha,
                          detail=self.paid_detail(sha))
            if not want <= seen:
                time.sleep(0.25)
        self.close_lease(lease, "all paid" if want <= self.paid() else "expired")

    def reset_doors(self):
        """On start: every door goes back to its base policy, and any lease the chain shows as open
        (the Gatekeeper died while it was open) is closed on the chain too."""
        open_ = {}
        if self.receipts.exists():
            for line in self.receipts.read_text(encoding="utf-8").splitlines():
                r = json.loads(line)
                if r.get("kind") == "lease_open":
                    open_[r["seal_id"]] = r["sandbox"]
                elif r.get("kind") == "lease_close":
                    open_.pop(r["seal_id"], None)
        for sb in sorted({t["sandbox"] for t in TEMPLATES.values()}):
            self.set_policy(sb, self.policies / f"{sb}.yaml")
        for name, sb in open_.items():
            chain.append(self.receipts, {"kind": "lease_close", "seal_id": name, "sandbox": sb,
                                         "why": "gatekeeper restart", "at": int(time.time())})
            self.emit("lease_close", sandbox=sb, seal_id=name, detail="gatekeeper restart")

    def close_lease(self, lease: dict, why: str):
        sb, name = lease["sandbox"], lease["rule_name"]
        while True:  # a door must never stay open because one CLI call failed
            try:
                self.set_policy(sb, self.policies / f"{sb}.yaml")
                break
            except (subprocess.SubprocessError, OSError) as e:
                self.emit("agent_step", sandbox=sb, seal_id=name, detail=f"closing failed, retrying: {type(e).__name__}")
                time.sleep(1)
        chain.append(self.receipts, {"kind": "lease_close", "seal_id": name, "sandbox": sb, "why": why,
                                     "at": int(time.time())})
        self.emit("lease_close", sandbox=sb, seal_id=name, detail=why)


def handler(gk: Gatekeeper, phone_side: bool):
    class H(BaseHTTPRequestHandler):
        def send(self, code, obj, ctype="application/json"):
            body = obj if isinstance(obj, bytes) else json.dumps(obj).encode()
            self.send_response(code)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)

        def body(self):
            n = int(self.headers.get("Content-Length") or 0)
            if n <= 0 or n > MAX_BODY:
                raise ValueError("bad body length")
            return json.loads(self.rfile.read(n))

        def do_GET(self):
            if not phone_side:  # loopback only: the village display
                if self.path.startswith("/api/events"):
                    after = self.path.partition("after=")[2]
                    return self.send(200, gk.events_after(int(after) if after.lstrip("-").isdigit() else -1))
                page, _, query = self.path.partition("?")
                if page == "/village":  # the page loads village.js relative to its own folder
                    self.send_response(302)
                    self.send_header("Location", "/village/" + ("?" + query if query else ""))
                    self.send_header("Content-Length", "0")
                    return self.end_headers()
                name = {"/village/": "index.html", "/village/village.js": "village.js"}.get(page)
                if not name:
                    return self.send(404, {"error": "not found"})
                ctype = "text/html" if name.endswith("html") else "text/javascript"
                return self.send(200, (VILLAGE_DIR / name).read_bytes(), ctype + "; charset=utf-8")
            if self.path == "/api/pending":
                return self.send(200, gk.cards())
            name = {"/": "index.html", "/phone.js": "phone.js", "/manifest.json": "manifest.json"}.get(self.path)
            if not name:
                return self.send(404, {"error": "not found"})
            ctype = {"html": "text/html", "js": "text/javascript", "json": "application/json"}[name.rsplit(".", 1)[1]]
            return self.send(200, (PHONE_DIR / name).read_bytes(), ctype + "; charset=utf-8")

        def do_POST(self):
            try:
                b = self.body()
                if phone_side and self.path == "/api/seal":
                    return self.send(200, gk.accept(b))
                if phone_side and self.path == "/api/enroll":
                    return self.send(200, gk.enroll(str(b.get("public_key"))))
                if phone_side and self.path == "/api/decline":
                    gk.decline(str(b.get("seal_id")))
                    return self.send(200, {"ok": True})
                if not phone_side and self.path == "/request":
                    return self.send(200, gk.request(b))
                return self.send(404, {"error": "not found"})
            except (SealError, LeaseError, ValueError, KeyError, TypeError, FileNotFoundError) as e:
                return self.send(400, {"error": str(e) or type(e).__name__})

        def log_message(self, fmt, *args):
            sys.stderr.write(("phone: " if phone_side else "ctl: ") + fmt % args + "\n")

    return H


def main():
    gk = Gatekeeper(Path(os.environ.get("GK_STATE", "state")), bytes.fromhex(os.environ["GK_PHONE_PUBKEY"]),
                    os.environ["BANK_HOST"], int(os.environ.get("BANK_PORT", "8765")),
                    Path(os.environ.get("BANK_LEDGER", "bank-ledger.jsonl")),
                    Path(os.environ.get("GK_POLICIES", str(HERE.parent / "policies"))),
                    os.environ.get("OPENSHELL", "openshell"), json.loads(os.environ.get("GK_SANDBOXES", "{}")))
    ph, pp = os.environ.get("GK_PHONE_ADDR", "0.0.0.0:8080").rsplit(":", 1)
    ctl = ThreadingHTTPServer(("127.0.0.1", int(os.environ.get("GK_CTL_PORT", "8079"))), handler(gk, False))
    threading.Thread(target=ctl.serve_forever, daemon=True).start()
    gk.reset_doors()  # no door stays open across a crash
    gk.emit("run_start", detail="gatekeeper up")
    if gk.openshell != "dry":
        threading.Thread(target=Collector(gk.state, gk.openshell, gk.sandboxes, gk.emit).run, daemon=True).start()
    ThreadingHTTPServer((ph, int(pp)), handler(gk, True)).serve_forever()


if __name__ == "__main__":
    main()
