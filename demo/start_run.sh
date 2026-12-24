#!/usr/bin/env bash
# Operator script on HUB: a fresh run dir, bank ledger and Gatekeeper on this checkout.
# Usage: demo/start_run.sh NAME PHONE_PUBKEY_HEX      Env: BANK_PORT (8766), PAYEES (json), GK_SANDBOXES
# Stops only the bank and Gatekeeper that the previous run left in ~/elf-run/live.
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd); base=$HOME/elf-run; run=$base/$1; pub=$2
[[ $1 =~ ^[A-Za-z0-9_-]+$ && $pub =~ ^[0-9a-f]{64}$ && ! -e $run ]] || { echo "bad name, bad key or run exists" >&2; exit 1; }
: "${GK_SANDBOXES:?}"
payees=$(realpath "${PAYEES:-$root/demo/payees.json}")
stop() {  # pid file, script name the process must be running
  local pid; pid=$(tr -d '[:space:]' < "$1" 2>/dev/null) || return 0
  tr '\0' ' ' < "/proc/$pid/cmdline" 2>/dev/null | grep -q "$2" || return 0
  kill "$pid"; while kill -0 "$pid" 2>/dev/null; do sleep 0.1; done
}
stop "$base/gk.pid" gatekeeper/server.py
stop "$base/live/bank.pid" bank/bank.py
umask 077
mkdir -p "$run/gk/books" "$run/gk/intents" "$run/inbox"
cp "$payees" "$run/gk/books/payees.json"
[ ! -d "$base/live/gk/enroll" ] || cp -r "$base/live/gk/enroll" "$run/gk/"  # keys phones offered, still only offers
echo "$pub" > "$run/pubkey"
host=$(ip -4 -o addr show eth0 | awk '{print $4}' | cut -d/ -f1)
export BANK_HOST=$host BANK_PORT=${BANK_PORT:-8766} BANK_LEDGER=$run/bank-ledger.jsonl
( set -a; . "$base/bank.env"; set +a; exec setsid python3 -B "$root/bank/bank.py" ) > "$run/bank.log" 2>&1 < /dev/null &
echo $! > "$run/bank.pid"
GK_STATE=$run/gk GK_PHONE_PUBKEY=$pub GK_PHONE_ADDR=$host:8080 GK_POLICIES=$root/policies OPENSHELL=openshell \
  setsid python3 -B "$root/gatekeeper/server.py" > "$run/gk.log" 2>&1 < /dev/null &
echo $! > "$base/gk.pid"
ln -sfn "$run" "$base/live"
for _ in $(seq 60); do curl -fsS "http://$host:8080/api/pending" >/dev/null 2>&1 && curl -fsS "http://$host:$BANK_PORT/health" >/dev/null 2>&1 \
  && { echo "up: $run"; exit 0; }; sleep 0.5; done
echo "not up after 30 s, see $run/*.log" >&2; exit 1
