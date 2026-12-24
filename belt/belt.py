"""The Belt: the only way data moves from one elf to a more powerful one.

It accepts an intent only if every field is typed and within limits (same rules as
schemas/intent.schema.json), the routing number passes its checksum and nothing extra is present. It parses JSON
and executes nothing, so a hostile file synced back from a sandbox can't do more than be refused.
Accepted intents are stored by their hash, which is the only name later stages use.
"""
import json
import re
from datetime import date
from pathlib import Path

from canonical import intent_sha256, account_ok

FIELDS = {"version", "doc_sha256", "kind", "payee_name", "account", "amount_minor", "currency",
          "reference", "due_date", "qr_matches_print", "warnings"}
REQUIRED = FIELDS - {"qr_matches_print", "warnings"}
# What the Mailroom may say about a document: names from this list only, never its own words.
WARNINGS = {"hidden_text", "instructions_to_reader", "account_change_notice", "third_party_approval", "field_contains_instruction"}
PAYEE_RE = re.compile(r"^[\w .,&'()/-]{1,70}$")
REF_RE = re.compile(r"^[A-Za-z0-9 /-]{0,35}$")
MAX_FILE = 4096


class BeltError(Exception):
    pass


def check_intent(it) -> dict:
    if not isinstance(it, dict):
        raise BeltError("not an object")
    if set(it) - FIELDS:
        raise BeltError(f"unexpected fields: {sorted(set(it) - FIELDS)}")
    if REQUIRED - set(it):
        raise BeltError(f"missing fields: {sorted(REQUIRED - set(it))}")
    if it["version"] != 1:
        raise BeltError("bad version")
    if not (isinstance(it["doc_sha256"], str) and re.fullmatch(r"[0-9a-f]{64}", it["doc_sha256"])):
        raise BeltError("bad doc_sha256")
    if it["kind"] not in ("bill", "reminder", "donation_request", "junk"):
        raise BeltError("bad kind")
    if not (isinstance(it["payee_name"], str) and PAYEE_RE.fullmatch(it["payee_name"])):
        raise BeltError("bad payee_name")
    if not account_ok(it["account"]):
        raise BeltError("bad account")
    a = it["amount_minor"]
    if type(a) is not int or not 1 <= a <= 10_000_000:
        raise BeltError("bad amount_minor")
    if it["currency"] != "USD":
        raise BeltError("bad currency")
    if not (isinstance(it["reference"], str) and REF_RE.fullmatch(it["reference"])):
        raise BeltError("bad reference")
    try:
        date.fromisoformat(it["due_date"])
    except (TypeError, ValueError):
        raise BeltError("bad due_date")
    if "qr_matches_print" in it and type(it["qr_matches_print"]) is not bool:
        raise BeltError("bad qr_matches_print")
    w = it.get("warnings", [])
    if not (isinstance(w, list) and len(w) == len(set(map(str, w))) and all(x in WARNINGS for x in w)):
        raise BeltError("bad warnings")
    return it


def move(src: Path, dest_dir: Path) -> str:
    """Validate one file an elf wrote and store it under its hash. Returns the hash."""
    if src.is_symlink() or not src.is_file() or src.stat().st_size > MAX_FILE:
        raise BeltError("not a small regular file")
    try:
        it = json.loads(src.read_text(encoding="utf-8"))
    except (ValueError, UnicodeDecodeError):
        raise BeltError("not JSON")
    check_intent(it)
    sha = intent_sha256(it)
    dest_dir.mkdir(parents=True, exist_ok=True)
    (dest_dir / f"{sha}.json").write_text(json.dumps(it, sort_keys=True), encoding="utf-8")
    return sha
