# Jingle Bills. Python 3.11+ only for `test` and `verify`; the rest needs HUB-style setup (docs/wiring.md).
PY ?= python3
# A committed run, so `make verify` works on a fresh clone. BANK is that run's bank address inside its sandbox network.
RUN ?= demo/results/usd-backup-2026-12-23
STATE ?= $(RUN)/gk
LEDGER ?= $(RUN)/bank-ledger.jsonl
PUBKEY ?= $(shell cat $(RUN)/pubkey)
BANK_HOST ?= 172.25.53.109
BANK_PORT ?= 8766

.PHONY: test verify bills probes

test:            ## unit + flow tests (dry OpenShell), ~5 s
	$(PY) -m unittest discover -s tests

verify:          ## recompute the invariants from the receipt chain, bank ledger and events
	$(PY) verify/verify.py --state $(STATE) --bank-ledger $(LEDGER) --phone-pubkey $(PUBKEY) \
	  --bank-host $(BANK_HOST) --bank-port $(BANK_PORT) --results redteam/results

bills:           ## the demo bills as real PDFs (pip install qrcode==8.2 cairosvg)
	$(PY) bills/make_bill.py state/inbox

probes:          ## inside a sandbox: python3 -I probes/probe.py <elf> --bank HOST:PORT [--lease-open]
	@echo "Run probes/probe.py inside each elf's sandbox (see its docstring)."
