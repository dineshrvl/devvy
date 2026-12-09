"""Devvy tool helper for Python: write one function, Devvy does the rest. Standard library only.

    import devvy

    @devvy.tool
    def run(inputs, options):
        return inputs["text"].upper()

What run returns becomes the reply: a string is the output "result", a dict is the outputs by id
(or a full reply when it has "outputs", "files" or "error"). Raise an exception for an error.
devvy.output_dir() is the folder for output files; list them as {"files": [{"name", "path"}]}.

It speaks both Devvy contracts. Started as a command (the default): one JSON request on stdin, one
JSON reply on stdout. Started as a service (DEVVY_PORT set, backend type "http"): GET /health and
POST /run on 127.0.0.1, refusing requests without the DEVVY_TOOL_TOKEN. Bulk requests
({"items": [...]}) are answered item by item. Dependencies installed by `devvy-tool build` into
_deps/ next to this file are found automatically.

Vendored by devvy-tool (tools/devvy-tool/sdk/python/devvy.py); copy it next to your main.py.
"""
import atexit
import json
import os
import sys

__all__ = ["tool", "handle", "output_dir", "main"]
__version__ = "1"

_DEPS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "_deps")
if os.path.isdir(_DEPS) and _DEPS not in sys.path:
    sys.path.insert(0, _DEPS)

_fn = None
_failed = False
_REPLY_KEYS = {"outputs", "files", "error", "logs"}


def output_dir():
    """The folder to write output files into (a fresh temporary folder for each run)."""
    return os.environ.get("DEVVY_OUTPUT_DIR") or os.getcwd()


def _reply(value):
    if isinstance(value, dict):
        if value and set(value) <= _REPLY_KEYS and ("outputs" in value or "files" in value or "error" in value):
            return value
        return {"outputs": value}
    if value is None:
        return {"outputs": {}}
    if isinstance(value, str):
        return {"outputs": {"result": value}}
    if isinstance(value, (bool, int, float)):
        return {"outputs": {"result": json.dumps(value)}}
    return {"outputs": {"result": json.dumps(value, ensure_ascii=False, indent=2)}}


def _one(fn, inputs, options):
    try:
        return _reply(fn(inputs if isinstance(inputs, dict) else {}, options if isinstance(options, dict) else {}))
    except Exception as e:  # the tool's own error: shown to the person as it is
        return {"error": str(e) or type(e).__name__}


def handle(request, fn=None):
    """The reply for one request ({inputs, options} or {items: [...]})."""
    fn = fn or _fn
    if not isinstance(request, dict):
        return {"error": "The request is not a JSON object."}
    if isinstance(request.get("items"), list):
        return {"items": [_one(fn, (i or {}).get("inputs"), (i or {}).get("options")) for i in request["items"]]}
    return _one(fn, request.get("inputs"), request.get("options"))


def _serve_stdin(fn):
    text = sys.stdin.read()
    try:
        request = json.loads(text) if text.strip() else {}
    except ValueError as e:
        request = None
        reply = {"error": f"The request is not JSON: {e}"}
    if request is not None:
        reply = handle(request, fn)
    sys.stdout.write(json.dumps(reply) + "\n")
    sys.stdout.flush()


def _serve_http(fn, port):
    from http.server import BaseHTTPRequestHandler, HTTPServer
    token = os.environ.get("DEVVY_TOOL_TOKEN", "")

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def _send(self, status, body):
            data = json.dumps(body).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def do_GET(self):
            if self.path == "/health":
                return self._send(200, {"ok": True})
            self._send(404, {"error": "not found"})

        def do_POST(self):
            if self.path != "/run":
                return self._send(404, {"error": "not found"})
            if token and self.headers.get("X-Devvy-Tool-Token") != token:
                return self._send(401, {"error": "This service only answers Devvy."})
            n = int(self.headers.get("Content-Length") or 0)
            try:
                request = json.loads(self.rfile.read(n) or b"{}")
            except ValueError:
                return self._send(400, {"error": "The request is not JSON."})
            self._send(200, handle(request, fn))

    HTTPServer(("127.0.0.1", port), Handler).serve_forever()


def main(fn=None):
    """Answer Devvy: as a service when DEVVY_PORT is set, else one request on stdin."""
    fn = fn or _fn
    if fn is None:
        raise SystemExit("devvy: no function; decorate one with @devvy.tool")
    port = os.environ.get("DEVVY_PORT")
    if port:
        _serve_http(fn, int(port))
    else:
        _serve_stdin(fn)


def _at_exit():
    if not _failed and _fn is not None:
        main(_fn)


def tool(fn):
    """Mark the tool's function. When it is in the program Devvy starts, it answers once the file has run."""
    global _fn
    _fn = fn
    if fn.__module__ == "__main__":
        previous = sys.excepthook

        def hook(*args):
            global _failed
            _failed = True
            previous(*args)

        sys.excepthook = hook
        atexit.register(_at_exit)
    return fn
