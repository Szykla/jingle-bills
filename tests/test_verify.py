import json, sys, pathlib, tempfile, time, unittest, io, contextlib
root = pathlib.Path(__file__).resolve().parents[1]
for d in ("belt", "gatekeeper", "bank", "tests", "verify"): sys.path.insert(0, str(root / d))
from test_flow import FlowTest, phone_seal, INTENT, SECRET
from signer import public_key
from canonical import canonical
import verify


class VerifyTest(FlowTest):
    def run_verify(self):
        s = pathlib.Path(self.d.name)
        with contextlib.redirect_stdout(io.StringIO()) as out:
            rc = verify.main(["--state", str(s / "gk"), "--bank-ledger", str(self.ledger),
                              "--phone-pubkey", public_key(SECRET).hex(), "--results", str(s / "none")])
        return rc, out.getvalue()

    def test_pass_then_fail_on_edit(self):
        self.gk.request({"template": "bank-put", "intent_sha256s": [self.sha]})
        self.gk.accept(phone_seal(self.gk.cards()[0]))
        self.bank.pay(self.sha, canonical(INTENT))
        for _ in range(40):
            if "lease_close" in self.kinds(): break
            time.sleep(0.1)
        rc, out = self.run_verify()
        self.assertEqual(rc, 0, out)
        # a payment nobody sealed
        other = dict(INTENT, amount_minor=99999)
        from canonical import intent_sha256
        self.bank.pay(intent_sha256(other), canonical(other))
        rc, out = self.run_verify()
        self.assertEqual(rc, 1); self.assertIn("4 payment", out)
        # an edited receipt line
        r = self.gk.receipts; r.write_text(r.read_text().replace('"why":"all paid"', '"why":"expired"'))
        rc, out = self.run_verify()
        self.assertIn("1 chain", out)


del FlowTest
if __name__ == "__main__":
    unittest.main()
