"""https on the home network for the phone page. Runs on Windows on HUB, because WSL is not reachable from the LAN.

A phone gives a page WebCrypto only over https. This listens on ONE LAN address with a self-signed certificate
and passes only the phone page's own paths to the Gatekeeper's phone listener. The control port is not
reachable through it. Nothing here faces the internet.

Usage: python phone/lan_https.py LAN_IP PORT http://GATEKEEPER:8080 CERT.pem KEY.pem
"""
import http.client
import ssl
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit

GET = {"/", "/phone.js", "/manifest.json", "/api/pending"}
POST = {"/api/seal", "/api/decline", "/api/enroll"}
MAX_BODY = 8192


def handler(host: str, port: int):
    class H(BaseHTTPRequestHandler):
        timeout = 20

        def forward(self, allowed):
            n = int(self.headers.get("Content-Length") or 0)
            if self.path not in allowed or not 0 <= n <= MAX_BODY:
                return self.send_error(404)
            c = http.client.HTTPConnection(host, port, timeout=90)  # opening a door can take a while
            try:
                c.request(self.command, self.path, self.rfile.read(n) if n else None, {"Content-Type": "application/json"})
                r = c.getresponse()
                body = r.read()
            except OSError:
                return self.send_error(502)
            finally:
                c.close()
            self.send_response(r.status)
            for k in ("Content-Type", "Cache-Control"):
                if r.getheader(k):
                    self.send_header(k, r.getheader(k))
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self): self.forward(GET)
        def do_POST(self): self.forward(POST)

    return H


class Server(ThreadingHTTPServer):
    daemon_threads = True

    def finish_request(self, request, client):  # handshake in the worker thread, so one slow client blocks nobody
        request.settimeout(20)
        super().finish_request(self.tls.wrap_socket(request, server_side=True), client)

    def handle_error(self, request, client):
        sys.stderr.write(f"{client[0]}: {sys.exc_info()[1]!r}\n")


def main(ip, port, target, cert, key):
    t = urlsplit(target)
    s = Server((ip, int(port)), handler(t.hostname, t.port or 80))
    s.tls = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    s.tls.minimum_version = ssl.TLSVersion.TLSv1_2
    s.tls.load_cert_chain(cert, key)
    print(f"https://{ip}:{port}/", flush=True)
    s.serve_forever()


if __name__ == "__main__":
    if len(sys.argv) != 6:
        sys.exit(__doc__)
    main(*sys.argv[1:])
