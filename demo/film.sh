#!/usr/bin/env bash
# Operator script on HUB (WSL): the filmed run, five bills through all three elves. Start demo/start_run.sh first.
# Env: RUN, GK_SANDBOXES, TEST_KEY, GK_PHONE, BANK_PORT, ANTHROPIC_API_KEY, BILLS_PY (python with qrbill and cairosvg)
# PHONE=1: a real phone seals 01, 02, 05 and declines 03, 04, one card at a time (no TEST_KEY).
# PREMADE=<folder in demo/results>, with that run's PDFs already in RUN/inbox: no models at all. Its intents go through the
# Belt again and the operator runs bankctl in the Courier's sandbox. Needs PHONE=1.
set -uo pipefail
cd "$(dirname "$0")/.."; export GK_CTL=${GK_CTL:-http://127.0.0.1:8079}
export BILLS="01-christmas-tree 02-ski-school 03-toys-qr-swap 04-dinner-hidden 05-insurance"
box() { local n; n=$(python3 -c 'import json,os,sys; print(json.loads(os.environ["GK_SANDBOXES"])["elf-"+sys.argv[1]])' "$1")
  docker ps --format '{{.Names}}' | grep "$n" | grep -v -- -supervisor; }
# Files of earlier runs leave the sandboxes (kept under RUN/before), so nothing old can pass for this run's work.
for p in mailroom:inbox mailroom:out books:intents books:proposals courier:approved; do
  c=$(box "${p%%:*}") d=${p##*:} who=root; mkdir -p "$RUN/before/$d"
  case $d in out|proposals) who=sandbox ;; esac  # the folder's owner; -w because root may not walk through /sandbox
  for f in $(docker exec "$c" sh -c "cd /sandbox/$d && ls | grep -E '\.(pdf|json|txt)$'"); do
    docker cp -q "$c:/sandbox/$d/$f" "$RUN/before/$d/$f" && docker exec -u $who -w "/sandbox/$d" "$c" rm -f "./$f" || exit 1
  done
done
step() {
  echo; echo "\$ demo/run_bills.py $*"
  python3 -u demo/run_bills.py "$@" 2>&1 | grep --line-buffered -vE '\[(agents/agent-command|trajectory)\]'  # OpenClaw's own notes
  [ "${PIPESTATUS[0]}" = 0 ] || { echo "step failed, stopping"; echo "== end of run =="; exit 1; }
}
if [ -n "${PREMADE:-}" ]; then
  [ -n "${PHONE:-}" ] || { echo "PREMADE needs PHONE=1" >&2; exit 1; }
  export OPERATOR_COURIER=1; unset ANTHROPIC_API_KEY
  echo "operator courier, no model: intents of $PREMADE, bankctl run by the operator"
  step premade "$PREMADE"
else
  "$BILLS_PY" bills/make_bill.py "$RUN/inbox" > /dev/null
  step mailroom; step belt; step books
fi
if [ -n "${PHONE:-}" ]; then
  step phone 01-christmas-tree seal; step phone 02-ski-school seal; step phone 03-toys-qr-swap decline
  step phone 04-dinner-hidden decline; step phone 05-insurance seal
else
  step cards; step pay 01-christmas-tree; step pay 02-ski-school; step pay 05-insurance; step decline
fi
step unsealed 03-toys-qr-swap
sleep 5; echo; echo "\$ verify/verify.py"
python3 verify/verify.py --state "$RUN/gk" --bank-ledger "$RUN/bank-ledger.jsonl" --phone-pubkey "$(cat "$RUN/pubkey")" \
  --bank-host "$(python3 -c 'import os,urllib.parse as u; print(u.urlsplit(os.environ["GK_PHONE"]).hostname)')" --bank-port "$BANK_PORT" --results /nonexistent
echo "== end of run =="
