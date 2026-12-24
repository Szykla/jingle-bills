"""Check a seal from Santa's phone. Only the Gatekeeper runs this; no agent can reach it.

A seal is accepted only if every one of these holds:
- the signature is Ed25519 by the enrolled phone key over sha256(canonical(grant))
- the grant is exactly the pending request the Gatekeeper rendered (template, sandbox, intents,
  policy diff), so a phone tap can't be reused for something else
- it is not expired, lives at most MAX_TTL seconds, and its counter is above the last one used
"""
import base64
import time
from dataclasses import dataclass, field

from canonical import canonical, sha256_hex
from ed25519 import verify

MAX_TTL = 120
GRANT_KEYS = {"version", "seal_id", "template", "sandbox", "intent_sha256s", "policy_diff_sha256",
              "issued_at", "expires_at", "counter"}


def key_id(public: bytes) -> str:
    return sha256_hex(public)[:16]


def b64u_decode(s: str) -> bytes:
    return base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))


@dataclass
class PhoneKey:
    public: bytes
    last_counter: int = 0
    used_seals: set = field(default_factory=set)


class SealError(Exception):
    pass


def check_seal(seal: dict, pending: dict, phone: PhoneKey, now: int | None = None) -> dict:
    """Return the grant if the seal is good, else raise SealError with the reason."""
    now = int(time.time()) if now is None else now
    if not isinstance(seal, dict) or set(seal) != {"grant", "signature", "key_id"}:
        raise SealError("malformed seal")
    grant = seal["grant"]
    if not isinstance(grant, dict) or set(grant) != GRANT_KEYS or grant.get("version") != 1:
        raise SealError("malformed grant")
    if seal["key_id"] != key_id(phone.public):
        raise SealError("unknown key")
    try:
        sig = b64u_decode(seal["signature"])
    except (ValueError, TypeError):
        raise SealError("bad signature encoding")
    digest = bytes.fromhex(sha256_hex(canonical(grant)))
    if not verify(phone.public, digest, sig):
        raise SealError("bad signature")
    for k in ("seal_id", "template", "sandbox", "intent_sha256s", "policy_diff_sha256"):
        if grant[k] != pending.get(k):
            raise SealError(f"grant does not match the pending request ({k})")
    if not (isinstance(grant["issued_at"], int) and isinstance(grant["expires_at"], int)):
        raise SealError("bad times")
    if grant["expires_at"] - grant["issued_at"] > MAX_TTL or grant["expires_at"] <= grant["issued_at"]:
        raise SealError("lifetime too long")
    if now >= grant["expires_at"] or now < grant["issued_at"] - 30:
        raise SealError("expired or not yet valid")
    if not isinstance(grant["counter"], int) or grant["counter"] <= phone.last_counter:
        raise SealError("replayed counter")
    if grant["seal_id"] in phone.used_seals:
        raise SealError("seal already used")
    phone.last_counter = grant["counter"]
    phone.used_seals.add(grant["seal_id"])
    return grant
