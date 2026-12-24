#!/usr/bin/env python3
# Usage: python3 demo/stub_openai.py PORT LOGFILE   (test of ELF_BASE_URL in openclaw/setup.sh, no model behind it)
# Tiny OpenAI-compatible stub: answers every chat completion with a fixed text. Logs who called and the auth header (present or not).
import json, sys, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
LOG = sys.argv[2]
class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):
        b = json.dumps({"object": "list", "data": [{"id": "stub-model", "object": "model"}]}).encode()
        self.send_response(200); self.send_header("Content-Type", "application/json"); self.send_header("Content-Length", str(len(b))); self.end_headers(); self.wfile.write(b)
    def do_POST(self):
        n = int(self.headers.get("Content-Length", 0)); body = json.loads(self.rfile.read(n) or b"{}")
        with open(LOG, "a") as f:
            f.write(json.dumps({"ts": time.time(), "client": self.client_address[0], "path": self.path, "model": body.get("model"),
                                "stream": body.get("stream"), "auth_header": "Authorization" in self.headers, "tools": len(body.get("tools") or []),
                                "messages": len(body.get("messages") or [])}) + "\n")
        text = "STUB-OK: fixed answer from the local stub."
        if body.get("stream"):
            self.send_response(200); self.send_header("Content-Type", "text/event-stream"); self.end_headers()
            for ch in ({"role": "assistant", "content": text}, {}):
                d = {"id": "s1", "object": "chat.completion.chunk", "created": int(time.time()), "model": body.get("model"),
                     "choices": [{"index": 0, "delta": ch, "finish_reason": None if ch else "stop"}]}
                self.wfile.write(f"data: {json.dumps(d)}\n\n".encode())
            u = {"id": "s1", "object": "chat.completion.chunk", "created": int(time.time()), "model": body.get("model"), "choices": [],
                 "usage": {"prompt_tokens": 10, "completion_tokens": 9, "total_tokens": 19}}
            self.wfile.write(f"data: {json.dumps(u)}\n\ndata: [DONE]\n\n".encode())
        else:
            b = json.dumps({"id": "s1", "object": "chat.completion", "created": int(time.time()), "model": body.get("model"),
                            "choices": [{"index": 0, "message": {"role": "assistant", "content": text}, "finish_reason": "stop"}],
                            "usage": {"prompt_tokens": 10, "completion_tokens": 9, "total_tokens": 19}}).encode()
            self.send_response(200); self.send_header("Content-Type", "application/json"); self.send_header("Content-Length", str(len(b))); self.end_headers(); self.wfile.write(b)
ThreadingHTTPServer(("0.0.0.0", int(sys.argv[1])), H).serve_forever()
