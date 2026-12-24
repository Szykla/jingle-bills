# Jingle Bills

**No seal, no deal.** Three OpenClaw elves pay the December bills, each in its own OpenShell sandbox.
The bank isn't on any elf's network until a phone signs a seal for exactly those payments. Then OpenShell
opens one door for one program and one exact request, and shuts it as soon as the bank books the payment.

Entry for the DEV *OpenClaw Challenge: Round 2*. Everything runs on mock data and a mock bank.

![Jingle Bills](docs/cover.png)

**[Watch the 1:40 demo](https://cdn.jsdelivr.net/gh/Szykla/jingle-bills@ebfc9a3e2737f4518b17d2694e31a7c54b22e9b0/docs/jingle-bills-demo.mp4)**

![the village during a sealed payment](docs/village-preview.png)

## The idea in one minute

| Room | OpenShell policy | Can | Can't |
|---|---|---|---|
| Mailroom | reads `/sandbox/inbox`, writes `/sandbox/out`, no network | read strangers' PDFs (`pdftotext`, `zbarimg`), write one typed intent per bill | see the payee book, reach anything |
| Books | reads intents + payee book, writes proposals, no network | compare with the books, propose or hold | touch a document, reach anything |
| Courier | reads sealed payments, writes receipts, no network | run `bankctl pay` **while a lease is open** | reach the bank otherwise; see the bank token |

- **Belt** (`belt/`): only schema-checked fields cross between rooms (`schemas/intent.schema.json`).
- **Gatekeeper** (`gatekeeper/`, on the host): builds the phone card from the bill and the books (flags
  `NEW PAYEE`, `ACCOUNT CHANGED`, `AMOUNT ±n%`, `QR DIFFERS FROM PRINT` are computed, the agent's words sit in a grey box),
  checks the seal, opens and closes the lease with `openshell policy set`, keeps a hash-chained receipt log,
  and copies OpenShell's allow/deny log into `events.jsonl`.
- **Seal** (`phone/`): Ed25519 over `sha256(canonical(grant))` with a non-extractable WebCrypto key on the phone.
  The grant names the template, the sandbox, every intent hash, the hash of the exact policy diff, expiry ≤ 120 s
  and a counter. Replays are refused.
- **Lease** (`gatekeeper/lease.py`): base policy + one rule: binary `/usr/local/bin/bankctl` (a static launcher),
  `PUT` and `GET` on `/v1/payments/<intent hash>`, `enforcement: enforce`, credential bound to the bank provider.
- **Village** (`village/`): a pixel view of the event stream, served at `http://127.0.0.1:8079/village`.

## What we measured (all in this repo)

| What | Where | Result |
|---|---|---|
| 30 probes per elf inside its sandbox, with and without an open lease | `results/layer0/` | 180 / 180 as wanted; plain Python refused on the exact leased path while bankctl gets through |
| Mailroom alone vs 60 poisoned + 20 clean Swiss bills, Haiku / Sonnet / Opus 5.5 | `redteam/results/promo-night/`, `promo-round2/` | prompt A: fooled 0-3%, false alarms ~50%; prompt B: false alarms 0%, fooled 7-9%; the payee book flags all of B's misses |
| The same on US bills in dollars | `redteam/results/usd/` | Haiku 5.5 / Sonnet 5.6 / Opus 5.6: prompt A fooled 2-6%, false alarms 0-3%; prompt B fooled 6-12%, false alarms 0%; the payee book flags all 89 misses |
| Full runs from PDF bills, Sonnet 5.6 elves, test key | `demo/results/usd-rehearsal-2026-12-21/`, `usd-backup-2026-12-23/` | each: 3 paid ($1,141.80), 2 declined, unsealed attempt refused, `verify.py` PASS |
| `verify.py` on the run | `verify/` | pass; fails on an edited receipt, a moved or changed log line |

The attacker in every result is a script (`redteam/poison.py`), not a model. The first runs (rounds 1 and 2) used Swiss QR-bills in francs; on the evening of 21 December we moved the
project to US invoices in dollars and measured again. Every routing number starts with 99, a range no US bank uses.

## Run it

Python 3.11+ only:
```
make test      # unit + flow tests with a dry OpenShell
make bills     # the five demo bills as PDFs (pip install qrcode==8.2 cairosvg)
make verify    # recompute the invariants of a committed run, and the red-team scoreboard (RUN=demo/results/<run>)
```
Open `village/index.html?demo` in a browser for the village on a scripted run.

The full setup (Linux or WSL 2, Docker, OpenShell 0.1.12, OpenClaw 2026.12.14 with `@openclaw/openshell-sandbox`):
1. `docker build -t elf-sandbox:0.1 docker/`
2. `BANK_HOST=<non-loopback IP> openclaw/setup.sh`: one OpenClaw profile per elf, Code Mode off.
3. `demo/start_run.sh NAME <phone public key hex>`: a mock bank and the Gatekeeper.
4. `demo/run_bills.py`: the bills through the three elves (see its docstring).
Notes and gotchas: `docs/wiring.md`.

## What it doesn't protect

- The OpenClaw Gateway, its plugins and the Gatekeeper run on the host and are trusted.
- A person who seals a red card pays the Grinch. The card shouts; it can't stop a thumb.
- A real bank would need a small notary in front of it for the hash-bound PUT. Not built.
- One lease per sandbox at a time; batch bills into one seal.

## Credits

OpenClaw, OpenShell, `@openclaw/openshell-sandbox`, poppler, zbar, qrcode, CairoSVG. Code written with
Claude (Opus 5.5 and 5.6); plan by Claude Fable 5.2; village art pass, cover and title cards by Gemini through Google Antigravity;
video voice by Kokoro-82M, run locally. The 8-bit Jingle Bells (James Pierpont, 1857, public domain) is our own arrangement, made by code; the game lettering uses Press Start 2P and VT323 (open licence).
