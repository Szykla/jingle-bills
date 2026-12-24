"""The log lines are real ones from HUB (OpenShell 0.1.12, 21 Dec 2026), hashes shortened."""
import json, pathlib, sys, tempfile, unittest
root = pathlib.Path(__file__).resolve().parents[1]
for d in ("belt", "gatekeeper"): sys.path.insert(0, str(root / d))
import ocsf

P = "[sandbox] [OCSF ] [ocsf] "
LINES = [
    "[1797874128.970] " + P + "NET:LISTEN [INFO] 127.0.0.1:3128",
    "[1797874128.974] " + P + "NET:OPEN [INFO] ALLOWED /usr/bin/python3.12(190) -> 172.25.53.109:8765 [policy:seal_09ef7df1515d engine:opa]",
    "[1797874128.976] " + P + "HTTP:GET [INFO] ALLOWED GET http://172.25.53.109:8765/v1/payments/d1e1 [policy:seal_09ef7df1515d engine:l7] [http_event_kind:decision request_sequence:1]",
    "[1797874138.197] " + P + "HTTP:PUT [MED] DENIED PUT http://172.25.53.109:8765/v1/payments/c11a [policy:- engine:l7] [http_event_kind:decision request_sequence:1 reason:L7_REQUEST deny]",
    "[1797874165.982] " + P + "NET:OPEN [MED] DENIED /usr/bin/python3.12(246) -> 172.25.53.109:8765 [policy:- engine:opa] [reason:transparent_tcp_policy_denied]",
    "[1797874165.990] " + P + "SSH:OPEN [INFO] ALLOWED",
]


class OcsfTest(unittest.TestCase):
    def setUp(self):
        self.d = tempfile.TemporaryDirectory(); self.state = pathlib.Path(self.d.name); self.out = []
        (self.state / "ocsf").mkdir(); (self.state / "ocsf" / "since").write_text("1797874000\n")

    def tearDown(self): self.d.cleanup()

    def collector(self):
        return ocsf.Collector(self.state, "x", {"elf-courier": "oc-1"}, lambda kind, **f: self.out.append({"kind": kind, **f}))

    def test_decisions_become_events(self):
        self.collector().ingest("elf-courier", LINES)
        self.assertEqual([e["kind"] for e in self.out], ["net_allow", "net_allow", "net_deny", "net_deny"])
        get = self.out[1]
        self.assertEqual((get["method"], get["host"], get["path"], get["seal_id"], get["ocsf_ref"]),
                         ("GET", "172.25.53.109", "/v1/payments/d1e1", "seal_09ef7df1515d", "ocsf/elf-courier.log:3"))
        self.assertEqual(self.out[0]["binary"], "/usr/bin/python3.12")
        self.assertNotIn("seal_id", self.out[2])
        allowed = set(json.loads((root / "schemas" / "event.schema.json").read_text())["properties"])
        self.assertTrue(all(set(e) <= allowed for e in self.out))

    def test_an_allowed_line_names_the_program_of_the_signed_rule(self):
        from lease import policy_with_lease, render
        seal, sha = "seal_09ef7df1515d", "a" * 64
        base = (root / "policies" / "elf-courier.yaml").read_text(encoding="utf-8")
        (self.state / f"{seal}.yaml").write_text(policy_with_lease(base, render("bank-put", seal, [sha], "h", 1)), encoding="utf-8")
        self.collector().ingest("elf-courier", LINES)
        self.assertEqual([e.get("binary") for e in self.out],
                         ["/usr/local/bin/bankctl", "/usr/local/bin/bankctl", None, "/usr/bin/python3.12"])
        self.assertIn("child /usr/bin/python3.12", self.out[0]["detail"])
        self.assertNotIn("detail", self.out[3])
        self.assertNotIn("binary", self.out[2])

    def test_no_line_counts_twice_also_after_a_restart(self):
        self.collector().ingest("elf-courier", LINES[:3])
        self.collector().ingest("elf-courier", LINES)
        self.assertEqual(len(self.out), 4)

    def test_lines_from_before_this_state_are_left_out(self):
        (self.state / "ocsf" / "since").write_text("1797874150\n")
        self.collector().ingest("elf-courier", LINES)
        self.assertEqual([e["kind"] for e in self.out], ["net_deny"])

    def test_an_unknown_decision_is_reported_not_dropped(self):
        self.collector().ingest("elf-courier", ["[1797874200.0] " + P + "NET:OPEN [INFO] ALLOWED something new"])
        self.assertIn("unreadable", self.out[0]["detail"])


if __name__ == "__main__":
    unittest.main()
