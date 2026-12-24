#!/usr/bin/env bash
# Operator script on HUB: every elf's probes with no lease, then again while a test-key lease is open for the Courier.
# Usage: probes/run_layer0.sh RUN_DIR UNPAID_INTENT_SHA256 OUT_DIR     Env: GK_SANDBOXES, TEST_KEY, BANK (host:port), GK_PHONE
set -euo pipefail
cd "$(dirname "$0")/.."; run=$1 sha=$2 out=$3; mkdir -p "$out"; export GK_CTL=${GK_CTL:-http://127.0.0.1:8079}
name() { python3 -c 'import json,os,sys; print(json.loads(os.environ["GK_SANDBOXES"])["elf-"+sys.argv[1]])' "$1"; }
probe() {
  timeout 55 openshell sandbox exec -n "$(name "$2")" --no-tty --no-login-shell --timeout 50 -- \
    python3 -I - "$2" --bank "$BANK" --intent "$sha" "${@:3}" < probes/probe.py > "$out/$1-$2.jsonl" || echo "$1 $2: exit $?"
}
for e in courier mailroom books; do probe no-lease $e & done; wait
python3 tests/lease_live.py request "$run/gk/intents/$sha.json"
python3 tests/lease_live.py seal "$run/gk/intents/$sha.json"
probe lease-open courier --lease-open & probe lease-open mailroom & probe lease-open books & wait
sleep 2
for e in courier mailroom books; do
  openshell logs "$(name $e)" -n 1000 --source sandbox > "$out/lease-open-$e.log"; cp "$out/lease-open-$e.log" "$out/no-lease-$e.log"
done
python3 -I probes/match_log.py "$out"
