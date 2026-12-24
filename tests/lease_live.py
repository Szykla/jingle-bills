"""Operator-run live check on HUB: ask for a seal, sign it with a throwaway test key, print what happened.
Usage: python3 tests/lease_live.py request|seal <intent.json>   Env: GK_CTL, GK_PHONE (urls), TEST_KEY (hex)"""
import base64, json, os, pathlib, sys, time, urllib.request
root = pathlib.Path(__file__).resolve().parents[1]
for d in ("belt", "gatekeeper", "tests"): sys.path.insert(0, str(root / d))
from canonical import canonical, intent_sha256, sha256_hex
from seal import key_id
from signer import public_key, sign


def post(url, obj):
    r = urllib.request.Request(url, json.dumps(obj).encode(), {"Content-Type": "application/json"})
    return json.loads(urllib.request.urlopen(r, timeout=70).read())


if __name__ == "__main__":
    secret, phone = bytes.fromhex(os.environ["TEST_KEY"]), os.environ["GK_PHONE"]
    sha = intent_sha256(json.load(open(sys.argv[2])))
    if sys.argv[1] == "request":
        print(post(os.environ["GK_CTL"] + "/request", {"template": "bank-put", "intent_sha256s": [sha], "reason": "live check"}))
    else:
        card = next(c for c in json.loads(urllib.request.urlopen(phone + "/api/pending").read())
                    if sha in c["pending"]["intent_sha256s"])
        print("card:", card["title"], [f["text"] for f in card["flags"]])
        now = int(time.time())
        grant = dict(card["pending"], version=1, issued_at=now, expires_at=now + card["ttl"], counter=now)
        sig = sign(secret, bytes.fromhex(sha256_hex(canonical(grant))))
        t = time.time()
        print(post(phone + "/api/seal", {"grant": grant, "signature": base64.urlsafe_b64encode(sig).rstrip(b"=").decode(),
                                         "key_id": key_id(public_key(secret))}), f"door open after {time.time() - t:.2f}s")
