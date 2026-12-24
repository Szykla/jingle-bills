"""Test-only Ed25519 signer (RFC 8032). Stands in for the phone in tests; never used by the system."""
import hashlib, sys, pathlib
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "gatekeeper"))
from ed25519 import G, L, p, _mul


def _compress(P):
    zinv = pow(P[2], p - 2, p)
    x, y = P[0] * zinv % p, P[1] * zinv % p
    return int.to_bytes(y | ((x & 1) << 255), 32, "little")


def _expand(secret):
    h = hashlib.sha512(secret).digest()
    a = int.from_bytes(h[:32], "little")
    a &= (1 << 254) - 8
    a |= 1 << 254
    return a, h[32:]


def public_key(secret: bytes) -> bytes:
    return _compress(_mul(_expand(secret)[0], G))


def sign(secret: bytes, msg: bytes) -> bytes:
    a, prefix = _expand(secret)
    A = _compress(_mul(a, G))
    r = int.from_bytes(hashlib.sha512(prefix + msg).digest(), "little") % L
    Rs = _compress(_mul(r, G))
    h = int.from_bytes(hashlib.sha512(Rs + A + msg).digest(), "little") % L
    return Rs + int.to_bytes((r + h * a) % L, 32, "little")
