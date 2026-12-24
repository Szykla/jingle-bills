"""End to end without OpenShell (dry mode): request -> card -> phone seal -> lease opens -> bank pays -> lease closes."""
import base64, json, sys, pathlib, tempfile, threading, time, unittest, urllib.request
from http.server import ThreadingHTTPServer
root = pathlib.Path(__file__).resolve().parents[1]
for d in ("belt", "gatekeeper", "bank", "tests"): sys.path.insert(0, str(root / d))
from canonical import canonical, intent_sha256, sha256_hex
from server import Gatekeeper, handler
from seal import SealError, key_id
from bank import Bank
from signer import public_key, sign
import chain

SECRET = bytes(range(32))
INTENT = {"version": 1, "doc_sha256": "0" * 64, "kind": "bill", "payee_name": "Evergreen Tree Delivery",
          "account": "991000216-4830071295", "amount_minor": 41280, "currency": "USD",
          "reference": "XMAS-2026", "due_date": "2099-12-28"}


def phone_seal(card, counter=1, secret=SECRET):
    now = int(time.time())
    grant = dict(card["pending"], version=1, issued_at=now, expires_at=now + card["ttl"], counter=counter)
    sig = sign(secret, bytes.fromhex(sha256_hex(canonical(grant))))
    return {"grant": grant, "signature": base64.urlsafe_b64encode(sig).rstrip(b"=").decode(),
            "key_id": key_id(public_key(SECRET))}


class FlowTest(unittest.TestCase):
    def setUp(self):
        self.d = tempfile.TemporaryDirectory(); s = pathlib.Path(self.d.name)
        self.ledger = s / "bank.jsonl"
        self.gk = Gatekeeper(s / "gk", public_key(SECRET), "bank.northpole.test", 8765, self.ledger, root / "policies", "dry")
        self.sha = intent_sha256(INTENT)
        (s / "gk" / "intents" / f"{self.sha}.json").write_text(json.dumps(INTENT))
        self.bank = Bank("tok", self.ledger)

    def tearDown(self): self.d.cleanup()

    def kinds(self): return [json.loads(l)["kind"] for l in self.gk.events.read_text().splitlines()]

    def test_one_tap_pays_and_closes(self):
        r = self.gk.request({"template": "bank-put", "intent_sha256s": [self.sha], "reason": "routine"})
        card = self.gk.cards()[0]
        self.assertIn("NEW PAYEE", " ".join(f["text"] for f in card["flags"]))
        self.gk.accept(phone_seal(card))
        self.assertEqual(self.gk.cards(), [])
        self.assertEqual(self.bank.pay(self.sha, canonical(INTENT))[0], 201)
        for _ in range(40):
            if "lease_close" in self.kinds(): break
            time.sleep(0.1)
        k = self.kinds()
        self.assertEqual(k[-1], "lease_close")
        self.assertLess(k.index("payment"), k.index("lease_close"))
        pay = next(e for e in self.gk.events_after(-1) if e["kind"] == "payment")
        self.assertEqual((pay["intent_sha256"], pay["detail"]), (self.sha, "$%.2f" % (INTENT["amount_minor"] / 100)))
        self.assertIn('"why":"all paid"', self.gk.receipts.read_text())
        self.assertEqual(chain.check(self.gk.receipts), (True, "ok"))

    def test_the_village_address_loads_its_script(self):
        srv = ThreadingHTTPServer(("127.0.0.1", 0), handler(self.gk, False))
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        try:
            r = urllib.request.urlopen(f"http://127.0.0.1:{srv.server_port}/village?demo")
            self.assertTrue(r.url.endswith("/village/?demo"))
            self.assertIn(b'src="village.js"', r.read())
            self.assertEqual(urllib.request.urlopen(r.url.split("?")[0] + "village.js").status, 200)
        finally:
            srv.shutdown(); srv.server_close()

    def test_open_policy_is_base_plus_the_signed_rule(self):
        self.gk.request({"template": "bank-put", "intent_sha256s": [self.sha]})
        card = self.gk.cards()[0]
        lease = next(iter(self.gk.pending.values()))["lease"]
        self.gk.accept(phone_seal(card))
        text = (self.gk.state / (lease["rule_name"] + ".yaml")).read_text(encoding="utf-8")
        base, rule = text.rsplit("network_policies: ", 1)
        self.assertEqual(base + "network_policies: {}\n", (root / "policies" / "elf-courier.yaml").read_text(encoding="utf-8"))
        self.assertEqual(sha256_hex(rule.strip().encode()), card["pending"]["policy_diff_sha256"])
        self.assertIn('"credential_binding":{"provider":"northpole-bank"}', rule)

    def test_restart_closes_a_door_left_open(self):
        self.gk.request({"template": "bank-put", "intent_sha256s": [self.sha]})
        self.gk.accept(phone_seal(self.gk.cards()[0]))   # door open, nothing paid
        gk2 = Gatekeeper(self.gk.state, self.gk.phone.public, "bank.northpole.test", 8765, self.ledger,
                         root / "policies", "dry")
        gk2.reset_doors()
        self.assertIn('"why":"gatekeeper restart"', self.gk.receipts.read_text())
        self.assertIn("policy set elf-courier", (self.gk.state / "events.jsonl").read_text())
        self.assertEqual(chain.check(self.gk.receipts), (True, "ok"))

    def test_replayed_seal_is_refused(self):
        self.gk.request({"template": "bank-put", "intent_sha256s": [self.sha]})
        card = self.gk.cards()[0]
        seal = phone_seal(card)
        self.gk.accept(seal)
        with self.assertRaises(SealError): self.gk.accept(seal)
        self.assertIn("seal_rejected", self.kinds())

    def test_agent_cannot_request_other_templates_or_unknown_intents(self):
        with self.assertRaises(Exception): self.gk.request({"template": "anything", "intent_sha256s": [self.sha]})
        with self.assertRaises(FileNotFoundError): self.gk.request({"template": "bank-put", "intent_sha256s": ["f" * 64]})


if __name__ == "__main__":
    unittest.main()
