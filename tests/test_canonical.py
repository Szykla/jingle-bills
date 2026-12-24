import sys, pathlib, unittest
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "belt"))
from canonical import canonical, intent_sha256, account_ok


class CanonicalTest(unittest.TestCase):
    def test_key_order_does_not_change_hash(self):
        a = {"b": 1, "a": "ü"}
        b = {"a": "ü", "b": 1}
        self.assertEqual(canonical(a), canonical(b))
        self.assertEqual(intent_sha256(a), intent_sha256(b))

    def test_any_change_changes_hash(self):
        self.assertNotEqual(intent_sha256({"amount_minor": 41280}), intent_sha256({"amount_minor": 41281}))

    def test_account(self):
        self.assertTrue(account_ok("991000216-4830071295"))
        self.assertTrue(account_ok("021000021-1234567"))      # a real, published routing number; made-up account
        self.assertFalse(account_ok("991000217-4830071295"))
        self.assertFalse(account_ok("not an account"))


if __name__ == "__main__":
    unittest.main()
