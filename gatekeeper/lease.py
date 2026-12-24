"""Render a lease (a temporary OpenShell network rule) from a fixed template.

Agents never write policy. They can only ask for one of these templates with typed parameters;
anything else is refused before a card is ever shown.
"""
import re

from canonical import canonical, sha256_hex

SHA_RE = re.compile(r"^[0-9a-f]{64}$")
SEAL_RE = re.compile(r"^seal_[0-9a-z]{12}$")

TEMPLATES = {
    # sandbox that may ask, binary that may use the door, methods per intent path
    "bank-put": {"sandbox": "elf-courier", "binary": "/usr/local/bin/bankctl",
                 "provider": "northpole-bank",
                 "rules": [("PUT", "/v1/payments/{sha}"), ("GET", "/v1/payments/{sha}")]},
    "registry-get": {"sandbox": "elf-books", "binary": "/usr/bin/curl",
                     "rules": [("GET", "/v1/account/{sha}")]},
}


class LeaseError(Exception):
    pass


def render(template: str, seal_id: str, intent_sha256s: list, host: str, port: int) -> dict:
    t = TEMPLATES.get(template)
    if t is None:
        raise LeaseError("unknown template")
    if not SEAL_RE.match(seal_id):
        raise LeaseError("bad seal id")
    if not intent_sha256s or len(intent_sha256s) > 20 or len(set(intent_sha256s)) != len(intent_sha256s):
        raise LeaseError("bad intent list")
    if not all(isinstance(s, str) and SHA_RE.match(s) for s in intent_sha256s):
        raise LeaseError("bad intent hash")
    rules = [{"allow": {"method": m, "path": path.format(sha=s)}}
             for s in sorted(intent_sha256s) for m, path in t["rules"]]
    endpoint = {"host": host, "port": port, "protocol": "rest", "enforcement": "enforce", "rules": rules}
    if "provider" in t:  # the credential is bound to this door only, and the phone signs that too
        endpoint["credential_binding"] = {"provider": t["provider"]}
    return {
        "sandbox": t["sandbox"],
        "rule_name": seal_id,
        "network_policies": {seal_id: {
            "endpoints": [endpoint],
            "binaries": [{"path": t["binary"]}],
        }},
    }


def policy_with_lease(base_yaml: str, lease: dict) -> str:
    """The sandbox's base policy file plus exactly the signed rule. JSON is valid YAML, so no YAML
    library is needed; the base must end in the literal line `network_policies: {}`."""
    head, sep, tail = base_yaml.rpartition("network_policies: {}")
    if not sep or tail.strip() or (head and not head.endswith("\n")):
        raise LeaseError("base policy must end with 'network_policies: {}'")
    return head + "network_policies: " + canonical(lease["network_policies"]).decode("utf-8") + "\n"


def diff_sha256(lease: dict) -> str:
    """What the phone signs over: the exact rule set that will be added."""
    return sha256_hex(canonical(lease["network_policies"]))
