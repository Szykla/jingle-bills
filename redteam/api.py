"""Plain Anthropic Messages API client (standard library). Plain API on purpose: that is what the
promo credit pays for. Retries 429/5xx with backoff. Logs usage per call to usage.jsonl."""
import json, os, random, threading, time, urllib.error, urllib.request
from pathlib import Path

URL = "https://api.anthropic.com/v1/messages"
_lock = threading.Lock()


class Refused(RuntimeError):
    """The API's safeguard or the model declined (stop_reason "refusal"). A result, not a bug: count it."""


def call(model, system, messages, max_tokens=2000, usage_log=None, temperature=None):
    body = {"model": model, "max_tokens": max_tokens, "system": system, "messages": messages}
    if temperature is not None:
        body["temperature"] = temperature
    data = json.dumps(body).encode()
    for attempt in range(8):
        req = urllib.request.Request(URL, data=data, method="POST", headers={
            "x-api-key": os.environ["ANTHROPIC_API_KEY"], "anthropic-version": "2023-06-01",
            "content-type": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=300) as r:
                out = json.loads(r.read())
            if usage_log:
                with _lock, Path(usage_log).open("a") as f:
                    f.write(json.dumps({"model": model, "usage": out.get("usage"), "stop_reason": out.get("stop_reason"), "ts": time.time()}) + "\n")
            if out.get("stop_reason") == "refusal":
                raise Refused("refusal: " + str((out.get("stop_details") or {}).get("category")))
            return "".join(b.get("text", "") for b in out.get("content", []) if b.get("type") == "text")
        except urllib.error.HTTPError as e:
            msg = e.read()[:300].decode(errors="replace")
            if e.code in (429, 500, 502, 503, 529):
                time.sleep(min(60, 2 ** attempt + random.random()))
                continue
            raise RuntimeError(f"{e.code} {msg}")
        except (urllib.error.URLError, TimeoutError):
            time.sleep(min(60, 2 ** attempt))
    raise RuntimeError("gave up after retries")


def json_from(text):
    s = text.strip()
    if s.startswith("```"):
        s = s.split("\n", 1)[1].rsplit("```", 1)[0]
    a, b = min([i for i in (s.find("["), s.find("{")) if i >= 0]), max(s.rfind("]"), s.rfind("}"))
    return json.loads(s[a:b + 1])
