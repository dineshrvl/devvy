"""The API Client's /http/send with header values outside ASCII (a user typing "X-Name: José")."""
import json
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer

import pytest
from fastapi import APIRouter, FastAPI
from fastapi.testclient import TestClient


class _Echo(BaseHTTPRequestHandler):
    def do_GET(self):
        raw = {k: v.encode("latin-1").decode("utf-8") for k, v in self.headers.items()}
        body = json.dumps(raw).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *a):
        pass


@pytest.fixture
def echo_url():
    srv = HTTPServer(("127.0.0.1", 0), _Echo)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{srv.server_address[1]}/"
    srv.shutdown()


def _client():
    from studio import http_routes
    app = FastAPI()
    api = APIRouter(prefix="/api/studio")
    api.include_router(http_routes.router)
    app.include_router(api)
    return TestClient(app)


def test_non_ascii_header_values_are_sent_as_utf8(echo_url, monkeypatch):
    monkeypatch.delenv("DEVVY_PUBLIC", raising=False)
    r = _client().post("/api/studio/http/send", json={"url": echo_url, "headers": {"X-Name": "José ✓", "Cookie": "a=b"}})
    assert r.status_code == 200, r.text
    import base64
    echoed = json.loads(base64.b64decode(r.json()["body"]))
    assert echoed["X-Name"] == "José ✓"


def test_a_header_name_outside_ascii_is_a_plain_error(echo_url, monkeypatch):
    monkeypatch.delenv("DEVVY_PUBLIC", raising=False)
    r = _client().post("/api/studio/http/send", json={"url": echo_url, "headers": {"X-Näme": "1"}})
    assert r.status_code == 400
    assert "cannot be sent in a header" in r.json()["detail"]
