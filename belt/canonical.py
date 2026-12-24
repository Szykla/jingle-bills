"""Canonical JSON and hashes shared by the Belt, the Gatekeeper and verify.py.

Standard library only, so verify.py can recompute everything without installs.
"""
import hashlib
import json
import re


def canonical(obj) -> bytes:
    """Sorted keys, no spaces, UTF-8. The only form we ever hash or sign."""
    return json.dumps(obj, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8")


def sha256_hex(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def intent_sha256(intent: dict) -> str:
    return sha256_hex(canonical(intent))


def account_ok(account: str) -> bool:
    """US account as "routing-account": nine digits that pass the ABA checksum, then 4 to 17 digits."""
    if not isinstance(account, str):
        return False
    m = re.fullmatch(r"([0-9]{9})-([0-9]{4,17})", account)
    return bool(m) and sum(int(d) * w for d, w in zip(m[1], (3, 7, 1) * 3)) % 10 == 0
