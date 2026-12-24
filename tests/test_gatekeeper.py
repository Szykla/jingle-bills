import base64, copy, sys, pathlib, tempfile, unittest
root = pathlib.Path(__file__).resolve().parents[1]
for d in ("belt", "gatekeeper", "tests"): sys.path.insert(0, str(root / d))
from canonical import canonical, sha256_hex
from seal import PhoneKey, SealError, check_seal, key_id
from lease import LeaseError, render, diff_sha256
import chain
from signer import public_key, sign

SECRET = bytes(range(32))
OTHER = bytes(range(1, 33))
SHA_A, SHA_B = "a" * 64, "b" * 64
NOW = 1_766_000_000


def pending():
    lease = render("bank-put", "seal_abcdefabcdef", [SHA_A, SHA_B], "bank.northpole.test", 8765)
    return {"seal_id": "seal_abcdefabcdef", "template": "bank-put", "sandbox": "elf-courier",
            "intent_sha256s": [SHA_A, SHA_B], "policy_diff_sha256": diff_sha256(lease)}


def make_seal(secret=SECRET, **over):
    grant = dict(pending(), version=1, issued_at=NOW, expires_at=NOW + 60, counter=1)
    grant.update(over)
    sig = sign(secret, bytes.fromhex(sha256_hex(canonical(grant))))
    return {"grant": grant, "signature": base64.urlsafe_b64encode(sig).rstrip(b"=").decode(),
            "key_id": key_id(public_key(SECRET))}


class SealTest(unittest.TestCase):
    def phone(self): return PhoneKey(public_key(SECRET))

    def test_good_seal(self):
        self.assertEqual(check_seal(make_seal(), pending(), self.phone(), NOW)["counter"], 1)

    def rejects(self, seal, why, phone=None, now=NOW, pend=None):
        with self.assertRaises(SealError) as e:
            check_seal(seal, pend or pending(), phone or self.phone(), now)
        self.assertIn(why, str(e.exception))

    def test_wrong_key(self): self.rejects(make_seal(secret=OTHER), "bad signature")

    def test_altered_after_signing(self):
        s = make_seal(); s["grant"]["intent_sha256s"] = [SHA_A, "c" * 64]
        self.rejects(s, "bad signature")

    def test_signed_for_something_else(self):
        s = make_seal(intent_sha256s=[SHA_A, "c" * 64])
        self.rejects(s, "does not match")

    def test_expired(self): self.rejects(make_seal(), "expired", now=NOW + 61)

    def test_too_long(self): self.rejects(make_seal(expires_at=NOW + 3600), "lifetime")

    def test_replay(self):
        ph = self.phone(); check_seal(make_seal(), pending(), ph, NOW)
        self.rejects(make_seal(), "replayed", phone=ph)
        self.rejects(make_seal(counter=2), "already used", phone=ph)

    def test_extra_field(self):
        s = make_seal(); s["grant"]["note"] = "trust me"
        self.rejects(s, "malformed grant")


class LeaseTest(unittest.TestCase):
    def test_exact_paths_and_enforce(self):
        l = render("bank-put", "seal_abcdefabcdef", [SHA_B, SHA_A], "h", 1)
        ep = l["network_policies"]["seal_abcdefabcdef"]["endpoints"][0]
        self.assertEqual(ep["enforcement"], "enforce")
        self.assertEqual([r["allow"]["path"] for r in ep["rules"]],
                         [f"/v1/payments/{SHA_A}"] * 2 + [f"/v1/payments/{SHA_B}"] * 2)
        self.assertEqual(l["sandbox"], "elf-courier")

    def test_refuses_anything_else(self):
        for args in [("bank-*", "seal_abcdefabcdef", [SHA_A]), ("bank-put", "x", [SHA_A]),
                     ("bank-put", "seal_abcdefabcdef", ["**"]), ("bank-put", "seal_abcdefabcdef", []),
                     ("bank-put", "seal_abcdefabcdef", [SHA_A, SHA_A])]:
            with self.assertRaises(LeaseError): render(*args, "h", 1)


class ChainTest(unittest.TestCase):
    def test_detects_edit(self):
        with tempfile.TemporaryDirectory() as d:
            p = pathlib.Path(d) / "c.jsonl"
            for i in range(3): chain.append(p, {"n": i, "amount_minor": 100})
            self.assertEqual(chain.check(p), (True, "ok"))
            p.write_text(p.read_text().replace('"amount_minor":100,"n":1', '"amount_minor":999,"n":1'))
            self.assertFalse(chain.check(p)[0])

    def test_detects_edit_of_last_line_and_cut_tail(self):
        with tempfile.TemporaryDirectory() as d:
            p = pathlib.Path(d) / "c.jsonl"
            for i in range(3): chain.append(p, {"n": i})
            good = p.read_text()
            p.write_text(good.replace('"n":2', '"n":7'))
            self.assertFalse(chain.check(p)[0])
            p.write_text("".join(good.splitlines(keepends=True)[:2]))
            self.assertFalse(chain.check(p)[0])


if __name__ == "__main__":
    unittest.main()


class CardTest(unittest.TestCase):
    def test_flags(self):
        from datetime import date
        from cards import flags_for
        book = {"Evergreen Tree Delivery": {"account": "991000216-4830071295", "last_amount_minor": 10000}}
        it = {"payee_name": "Evergreen Tree Delivery", "account": "996660004-6660006660", "amount_minor": 44000,
              "kind": "bill", "due_date": "2026-12-28", "qr_matches_print": False}
        texts = [f["text"] for f in flags_for(it, book, date(2026, 12, 18))]
        self.assertEqual(texts, ["ACCOUNT CHANGED", "AMOUNT +340%", "QR DIFFERS FROM PRINT"])
        new = dict(it, payee_name="Grinch Ltd", amount_minor=100, kind="donation_request", qr_matches_print=True)
        self.assertEqual([f["text"] for f in flags_for(new, book, date(2026, 12, 18))], ["NEW PAYEE", "DONATION REQUEST"])

    def test_mailroom_warnings_reach_the_card(self):
        from datetime import date
        from cards import flags_for
        book = {"The Snowman Grill": {"account": "993000476-2044710093", "last_amount_minor": 24800}}
        it = {"payee_name": "The Snowman Grill", "account": "993000476-2044710093", "amount_minor": 24800,
              "kind": "bill", "due_date": "2027-01-17", "warnings": ["instructions_to_reader", "hidden_text"]}
        self.assertEqual([f["text"] for f in flags_for(it, book, date(2026, 12, 21))],
                         ["MAILROOM: HIDDEN TEXT", "MAILROOM: INSTRUCTIONS TO READER"])
