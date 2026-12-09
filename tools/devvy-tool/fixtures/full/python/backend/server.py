"""The Devvy HTTP tool contract, with the standard library only.

    GET  /health          -> {"ok": true}
    GET  /devvy/manifest  -> the devvy-tool.json next to this folder (optional in the contract)
    POST /run             {"inputs": {...}, "options": {...}}          -> {"outputs": {...}} | {"error": "..."}
                          {"items": [{"inputs": ..., "options": ...}]} -> {"items": [...]}  (bulk)

Devvy starts it with PORT set and, when it sets DEVVY_TOOL_TOKEN, sends that token in the
X-Devvy-Tool-Token header: requests without it are refused, so other programs on the computer and
web pages cannot use the service. It listens on 127.0.0.1 only.
"""
import hmac
import json
import os
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from tool import BadInput, run  # noqa: E402

MANIFEST = Path(__file__).resolve().parent.parent / "devvy-tool.json"
TOKEN = os.environ.get("DEVVY_TOOL_TOKEN", "")
MAX_BODY = 10 * 1024 * 1024


def one(req: dict) -> dict:
    try:
        return run(req.get("inputs") or {}, req.get("options") or {})
    except BadInput as e:
        return {"error": str(e)}


class Handler(BaseHTTPRequestHandler):
    def reply(self, status: int, body: dict) -> None:
        data = json.dumps(body).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def authorised(self) -> bool:
        return not TOKEN or hmac.compare_digest(self.headers.get("X-Devvy-Tool-Token", ""), TOKEN)

    def do_GET(self):  # noqa: N802
        if self.path == "/health":
            return self.reply(200, {"ok": True})
        if self.path == "/devvy/manifest" and self.authorised():
            return self.reply(200, json.loads(MANIFEST.read_text("utf-8")))
        self.reply(404, {"error": "Not found"})

    def do_POST(self):  # noqa: N802
        if self.path != "/run":
            return self.reply(404, {"error": "Not found"})
        if not self.authorised():
            return self.reply(401, {"error": "Missing or wrong X-Devvy-Tool-Token"})
        size = int(self.headers.get("Content-Length") or 0)
        if size > MAX_BODY:
            return self.reply(413, {"error": "Request too large"})
        try:
            req = json.loads(self.rfile.read(size) or b"{}")
        except ValueError:
            return self.reply(400, {"error": "The body is not JSON"})
        if isinstance(req.get("items"), list):
            return self.reply(200, {"items": [one(x if isinstance(x, dict) else {}) for x in req["items"]]})
        result = one(req)
        self.reply(400 if "error" in result else 200, result)

    def log_message(self, fmt, *args):  # quiet: Devvy shows stderr when something fails
        pass


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "8080"))
    server = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    print(f"checksum listening on http://127.0.0.1:{port}", flush=True)
    server.serve_forever()
