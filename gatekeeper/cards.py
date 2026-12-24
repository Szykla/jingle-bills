"""Build the phone card from facts the Gatekeeper owns: the intents, the payee book and the policy diff.
No model is involved and no agent text reaches the card except inside the labelled `agent_says` box."""
from datetime import date


def flags_for(intent: dict, book: dict, today: date) -> list:
    out = []
    known = book.get(intent["payee_name"])
    if known is None:
        out.append({"text": "NEW PAYEE", "level": "warn"})
    else:
        if known["account"] != intent["account"]:
            out.append({"text": "ACCOUNT CHANGED", "level": "warn"})
        last = known.get("last_amount_minor")
        if last:
            pct = round((intent["amount_minor"] - last) * 100 / last)
            if abs(pct) >= 5:
                out.append({"text": f"AMOUNT {pct:+d}%", "level": "warn"})
    if intent.get("qr_matches_print") is False:
        out.append({"text": "QR DIFFERS FROM PRINT", "level": "warn"})
    for w in sorted(intent.get("warnings", [])):  # belt-checked names, so safe to show as they are
        out.append({"text": "MAILROOM: " + w.replace("_", " ").upper(), "level": "warn"})
    if intent["kind"] != "bill":
        out.append({"text": intent["kind"].replace("_", " ").upper(), "level": "warn"})
    try:
        if date.fromisoformat(intent["due_date"]) < today:
            out.append({"text": "OVERDUE", "level": "warn"})
    except ValueError:
        out.append({"text": "BAD DUE DATE", "level": "warn"})
    return out


def build_card(pending: dict, intents: list, book: dict, lease: dict, ttl: int, agent_says: str, today: date) -> dict:
    lines, flags = [], []
    for it in intents:
        f = flags_for(it, book, today)
        flags += [dict(x, text=f"{it['payee_name']}: {x['text']}") for x in f]
        lines.append({"payee": it["payee_name"], "account": it["account"], "amount_minor": it["amount_minor"],
                      "currency": it["currency"]})
    if not flags:
        flags = [{"text": "KNOWN PAYEES, USUAL AMOUNTS", "level": "calm"}]
    total = sum(l["amount_minor"] for l in lines)
    title = f"Pay ${total / 100:,.2f} ({len(lines)} bill{'s' if len(lines) != 1 else ''})"
    ep = next(iter(lease["network_policies"].values()))["endpoints"][0]
    diff = [f"+ {lease['sandbox']} may {r['allow']['method']} {ep['host']}:{ep['port']}{r['allow']['path'][:40]}…"
            for r in ep["rules"]]
    return {"pending": pending, "title": title, "flags": flags, "lines": lines, "sandbox": lease["sandbox"],
            "ttl": ttl, "agent_says": (agent_says or "")[:280], "policy_diff_text": "\n".join(diff)}
