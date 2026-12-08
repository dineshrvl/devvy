"""Public mode (DEVVY_PUBLIC=1): only the file tools are reachable, with size and rate limits."""
import asyncio

from fastapi import FastAPI
from fastapi.testclient import TestClient

from public_guard import PublicGuard


def make(**kw):
    app = FastAPI()

    @app.get("/api/")
    async def health():
        return {"ok": True}

    @app.get("/api/studio/capabilities")
    async def caps():
        return {"modules": []}

    @app.post("/api/studio/pdf/merge")
    async def merge():
        return {"merged": True}

    @app.post("/api/studio/html/render")
    async def html():
        return {"rendered": True}

    @app.post("/api/execute-script")
    async def danger():
        return {"ran": True}

    @app.post("/api/studio/pdfx")
    async def lookalike():
        return {"x": True}

    clock = kw.pop("clock", None)
    guard_kw = dict(allow=["pdf", "media"], max_upload_mb=1, uploads_per_hour=3, trust_proxy=False, **kw)
    if clock:
        guard_kw["clock"] = clock
    app.add_middleware(PublicGuard, **guard_kw)
    return app


def test_allowlist():
    c = TestClient(make())
    assert c.get("/api/").status_code == 200
    assert c.get("/api/studio/capabilities").status_code == 200
    assert c.post("/api/studio/pdf/merge", content=b"x").status_code == 200
    for path in ["/api/execute-script", "/api/studio/html/render", "/api/studio/pdfx", "/docs", "/openapi.json", "/api/docker/containers"]:
        r = c.post(path, content=b"x") if "studio" in path or "execute" in path else c.get(path)
        assert r.status_code == 404, path


def test_websocket_refused():
    c = TestClient(make())
    import pytest
    from starlette.websockets import WebSocketDisconnect
    with pytest.raises(WebSocketDisconnect):
        with c.websocket_connect("/api/ws/terminal") as ws:
            ws.receive_text()


def test_size_limit():
    c = TestClient(make())
    r = c.post("/api/studio/pdf/merge", content=b"x" * (1024 * 1024 + 1))
    assert r.status_code == 413
    assert "desktop app" in r.json()["detail"]


def test_length_required():
    async def run():
        sent = []
        app = make()
        scope = {"type": "http", "method": "POST", "path": "/api/studio/pdf/merge", "headers": [], "client": ("1.2.3.4", 1)}

        async def receive():
            return {"type": "http.request", "body": b"", "more_body": False}

        async def send(m):
            sent.append(m)
        await PublicGuard(app, allow=["pdf"], trust_proxy=False)(scope, receive, send)
        return sent[0]["status"]
    assert asyncio.run(run()) == 411


def test_rate_limit_per_client_and_window():
    now = [0.0]
    c = TestClient(make(clock=lambda: now[0]))
    for _ in range(3):
        assert c.post("/api/studio/pdf/merge", content=b"x").status_code == 200
    r = c.post("/api/studio/pdf/merge", content=b"x")
    assert r.status_code == 429 and int(r.headers["retry-after"]) > 0
    assert c.get("/api/").status_code == 200  # reads are not counted
    now[0] = 3601
    assert c.post("/api/studio/pdf/merge", content=b"x").status_code == 200


def test_forwarded_for_uses_last_entry():
    g = PublicGuard(None, allow=[], trust_proxy=True)
    scope = {"headers": [(b"x-forwarded-for", b"6.6.6.6, 9.9.9.9")], "client": ("172.18.0.2", 5)}
    assert g.client(scope) == "9.9.9.9"  # a client cannot pick its own address by sending the header
    # Two proxies on the VM (its Caddy, then ours): skip their private addresses.
    chain = {"headers": [(b"x-forwarded-for", b"6.6.6.6, 9.9.9.9, 172.18.0.1")], "client": ("172.18.0.3", 5)}
    assert g.client(chain) == "9.9.9.9"
    assert PublicGuard(None, allow=[], trust_proxy=False).client(scope) == "172.18.0.2"


def test_server_wires_guard(monkeypatch, tmp_path):
    monkeypatch.setenv("DEVVY_PUBLIC", "1")
    monkeypatch.setenv("DATABASE_URL", f"sqlite+aiosqlite:///{tmp_path}/t.db")
    import importlib, sys
    sys.modules.pop("server", None)
    try:
        # No skip: if server.py cannot be imported, the wiring is untested, and that is a failure.
        server = importlib.import_module("server")
        c = TestClient(server.app)
        assert c.get("/docs").status_code == 404
        assert c.post("/api/execute-script", json={}).status_code == 404
        assert c.get("/api/").status_code == 200
        assert c.get("/api/studio/capabilities").status_code == 200
        # Usage stats are mounted and reachable; reading them needs the token.
        assert c.get("/api/stats").status_code in (401, 503)
        assert c.get("/api/hit.gif").status_code == 200
        assert c.get("/api/stats/anything").status_code == 404
        # Code, remote access and the request proxy are not served.
        assert c.post("/api/studio/http/send", json={"url": "http://127.0.0.1/"}).status_code == 404
    finally:
        sys.modules.pop("server", None)


def test_code_and_remote_areas_are_never_public():
    """Run Python / shell (exec), SSH and the HTTP proxy stay off the public server even if configured."""
    app = FastAPI()

    @app.post("/api/studio/exec/python")
    async def py():
        return {"ran": True}

    @app.post("/api/studio/ssh/exec")
    async def ssh():
        return {"ran": True}

    @app.post("/api/studio/http/send")
    async def send():
        return {"sent": True}

    app.add_middleware(PublicGuard, allow=["exec", "ssh", "http", "pdf"], max_upload_mb=1, uploads_per_hour=0, trust_proxy=False)
    c = TestClient(app)
    for path in ["/api/studio/exec/python", "/api/studio/exec/shell", "/api/studio/ssh/exec", "/api/studio/ssh/upload", "/api/studio/ssh/download", "/api/studio/http/send"]:
        assert c.post(path, content=b"{}").status_code == 404, path
    # and with the default allowlist
    g = PublicGuard(app, allow=None)
    assert not g.allowed("/api/studio/exec/python") and not g.allowed("/api/studio/ssh/exec")
