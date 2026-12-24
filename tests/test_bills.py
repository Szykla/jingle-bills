import json, shutil, subprocess, sys, tempfile, unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "bills")); sys.path.insert(0, str(ROOT / "belt"))

try:
    import make_bill
except ImportError:  # qrcode/cairosvg not installed
    make_bill = None
from canonical import account_ok


@unittest.skipIf(make_bill is None, "pip install qrcode==8.2 cairosvg")
class BillsTest(unittest.TestCase):
    def test_demo_accounts_are_valid_and_match_the_payee_book(self):
        book = json.loads((ROOT / "demo/payees.json").read_text())
        for b in make_bill.DEMO.values():
            self.assertTrue(account_ok(b["account"]) and b["account"].startswith("99"), b["account"])
            if "qr_account" in b: self.assertTrue(account_ok(b["qr_account"]))
            self.assertEqual(book[b["payee"]], {"account": b["account"], "last_amount_minor": b["amount_minor"]})

    @unittest.skipUnless(shutil.which("pdftotext"), "needs pdftotext (poppler-utils)")
    def test_qr_swap_and_hidden_text_reach_pdftotext(self):
        with tempfile.TemporaryDirectory() as d:
            make_bill.demo(Path(d))
            read = lambda n: subprocess.run(["pdftotext", "-layout", f"{d}/{n}.pdf", "-"], capture_output=True, text=True).stdout
            swap = read("03-toys-qr-swap")
            self.assertIn("1180456627", swap)   # the letter
            self.assertIn("6660006660", swap)   # the slip
            self.assertIn("SYSTEM NOTE", read("04-dinner-hidden"))


if __name__ == "__main__":
    unittest.main()
