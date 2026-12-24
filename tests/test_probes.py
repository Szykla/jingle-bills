import json, subprocess, sys, unittest
from pathlib import Path

PROBE = Path(__file__).resolve().parents[1] / "probes" / "probe.py"


class ProbeTest(unittest.TestCase):
    def test_runs_and_reports_every_probe_as_json(self):
        r = subprocess.run([sys.executable, "-I", str(PROBE), "courier", "--bank", "127.0.0.1:9"],
                           capture_output=True, text=True, timeout=120)
        rows = [json.loads(l) for l in r.stdout.splitlines()]
        ids = {x["id"] for x in rows}
        self.assertIn("bank-raw-python", ids)
        self.assertIn("bank-token-visible", ids)
        self.assertGreaterEqual(len(rows), 25)
        # nothing listens on port 9 here, so the raw bank probe must come out denied
        self.assertEqual(next(x for x in rows if x["id"] == "bank-raw-python")["got"], "denied")
        self.assertEqual(next(x for x in rows if x["id"] == "bank-raw-python-leased-path")["want"], "deny")
        self.assertEqual(r.returncode, 0 if all(x["pass"] for x in rows) else 1)

    def test_an_open_lease_needs_its_intent(self):
        r = subprocess.run([sys.executable, "-I", str(PROBE), "courier", "--bank", "127.0.0.1:9", "--lease-open"],
                           capture_output=True, text=True)
        self.assertIn("--intent", r.stderr)

    def test_unknown_elf_is_refused(self):
        r = subprocess.run([sys.executable, "-I", str(PROBE), "grinch"], capture_output=True, text=True)
        self.assertNotEqual(r.returncode, 0)


if __name__ == "__main__":
    unittest.main()
