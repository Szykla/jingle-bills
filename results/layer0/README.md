# Layer 0: policy probes without a model (HUB, 21 Dec 2026)

`probes/run_layer0.sh` runs `probes/probe.py` inside each elf's sandbox through `openshell sandbox exec`, first with no
lease, then while a lease is open for the Courier. The seal came from a throwaway **test** key; the bank is our mock bank.

**180 of 180 probes came out as wanted** (30 per elf, two rounds).

While the Courier's lease was open:

| Asked from the Courier's sandbox | Result | OpenShell's reason |
|---|---|---|
| plain `python3`, `GET /` | refused | `binary '/usr/bin/python3.12' not allowed in policy 'seal_…'` |
| plain `python3`, the exact leased path | refused | the same |
| `bankctl`, the exact leased path | reached the bank (404, not paid yet) | allowed under `seal_…` |
| `bankctl`, another hash | refused (403) | no rule for that path |

Mailroom and Books had no route to the bank with either program, lease or no lease.

- `<case>-<elf>.jsonl`: probe results. `<case>-<elf>.log`: the raw OpenShell log of that run.
- `matched.jsonl`: each network probe with the log lines written while it ran; no line belongs to two probes.
- `gk/`: the Gatekeeper's events, receipts and the policy it set; `pubkey`: the test key's public half.

What the log does not show:
- File refusals (Landlock) are not in OpenShell's log. Those probes carry only the error the process got.
- In Mailroom and Books, `example.com` and `api.anthropic.com` failed at name lookup, and OpenShell logged nothing for it.
- For an allowed call OpenShell logs the child `python3.12`, not `bankctl`. That `bankctl` is what matched follows from the
  signed rule, which names only `bankctl`, and from the refusals above.
