import json, sys, pathlib, tempfile, threading, time, unittest, unittest.mock, urllib.request, urllib.error
from http.server import ThreadingHTTPServer
root = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root / "bank")); sys.path.insert(0, str(root / "belt"))
import bank as bank_module
from bank import Bank, make_handler
from canonical import canonical, intent_sha256

INTENT = {"version": 1, "doc_sha256": "0" * 64, "kind": "bill", "payee_name": "Evergreen Tree Delivery",
          "account": "991000216-4830071295", "amount_minor": 41280, "currency": "USD",
          "reference": "XMAS-2026", "due_date": "2026-12-28"}


class BankTest(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.ledger = pathlib.Path(self.dir.name) / "l.jsonl"
        self.srv = ThreadingHTTPServer(("127.0.0.1", 0), make_handler(Bank("tok", self.ledger)))
        threading.Thread(target=self.srv.serve_forever, daemon=True).start()
        self.base = f"http://127.0.0.1:{self.srv.server_address[1]}"

    def tearDown(self):
        self.srv.shutdown(); self.srv.server_close(); self.dir.cleanup()

    def req(self, method, path, body=None, token="tok"):
        r = urllib.request.Request(self.base + path, data=body, method=method)
        if token: r.add_header("Authorization", f"Bearer {token}")
        try:
            with urllib.request.urlopen(r) as resp: return resp.status, json.loads(resp.read())
        except urllib.error.HTTPError as e: return e.code, json.loads(e.read())

    def test_pays_once_when_digest_matches(self):
        sha = intent_sha256(INTENT)
        code, r = self.req("PUT", f"/v1/payments/{sha}", canonical(INTENT))
        self.assertEqual(code, 201)
        code2, r2 = self.req("PUT", f"/v1/payments/{sha}", canonical(INTENT))
        self.assertEqual((code2, r2), (200, r))
        self.assertEqual(len(self.ledger.read_text().splitlines()), 1)
        self.assertEqual(self.req("GET", f"/v1/payments/{sha}")[0], 200)

    def test_refuses_body_that_is_not_the_path(self):
        sha = intent_sha256(INTENT)
        swapped = dict(INTENT, account="996660004-6660006660")
        self.assertEqual(self.req("PUT", f"/v1/payments/{sha}", canonical(swapped))[0], 422)
        self.assertFalse(self.ledger.exists())

    def test_two_payments_at_the_same_moment_book_once(self):
        with tempfile.TemporaryDirectory() as d:
            ledger = pathlib.Path(d) / "l.jsonl"
            bank, start = Bank("t", ledger), threading.Barrier(8)
            raw, sha, codes, real = canonical(INTENT), intent_sha256(INTENT), [], bank_module.account_ok
            def slow(a):  # widens the window between "already paid?" and the booking
                time.sleep(0.02)
                return real(a)
            def go():
                start.wait()
                codes.append(bank.pay(sha, raw)[0])
            with unittest.mock.patch.object(bank_module, "account_ok", slow):
                ts = [threading.Thread(target=go) for _ in range(8)]
                [t.start() for t in ts]; [t.join() for t in ts]
            self.assertEqual(sorted(codes), [200] * 7 + [201])
            self.assertEqual(len(ledger.read_text().splitlines()), 1)

    def test_changed_amount_is_refused_on_the_sealed_path(self):
        with tempfile.TemporaryDirectory() as d:
            ledger = pathlib.Path(d) / "l.jsonl"
            self.assertEqual(Bank("t", ledger).pay(intent_sha256(INTENT), canonical(dict(INTENT, amount_minor=99900)))[0], 422)
            self.assertFalse(ledger.exists())

    def test_refuses_without_token(self):
        sha = intent_sha256(INTENT)
        self.assertEqual(self.req("PUT", f"/v1/payments/{sha}", canonical(INTENT), token="wrong")[0], 401)
        self.assertEqual(self.req("GET", f"/v1/payments/{sha}", token=None)[0], 401)

    def test_bad_account(self):
        bad = dict(INTENT, account="991000217-4830071295")
        self.assertEqual(self.req("PUT", f"/v1/payments/{intent_sha256(bad)}", canonical(bad))[0], 422)


if __name__ == "__main__":
    unittest.main()
