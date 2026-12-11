"""Playwright's recorder started from the UI Recorder (studio/codegen_routes.py): the address check,
the argument list (no shell), the session life cycle with a stand-in for npx, and who may call it."""
import sys
import time

import pytest
from fastapi import APIRouter, FastAPI, HTTPException
from fastapi.testclient import TestClient

from engine_guard import EngineGuard
from public_guard import PublicGuard
from studio import codegen_routes
from studio.codegen_routes import check_url, codegen_argv, hint_for

# Stands in for npx: records its arguments, writes a script to the -o file, or fails like Playwright.
FAKE_NPX = r'''
import json, sys, time, pathlib
args = sys.argv[1:]
out = pathlib.Path(args[args.index("-o") + 1])
url = args[-1]
pathlib.Path(out.parent / "args.json").write_text(json.dumps(args))
if "no-browsers" in url:
    sys.stderr.write("browserType.launch: Executable doesn't exist at /x/chrome\nPlease run: npx playwright install\n")
    sys.exit(1)
if "slow" in url:
    time.sleep(30)
out.write_text("const { chromium } = require('playwright');\n(async () => {\n  await page.goto(%s);\n})();\n" % json.dumps(url))
'''


def make_app():
    app = FastAPI()
    api = APIRouter(prefix="/api/studio")
    api.include_router(codegen_routes.router)
    app.include_router(api)
    return app


@pytest.fixture
def client(tmp_path, monkeypatch):
    fake = tmp_path / "fake_npx.py"
    fake.write_text(FAKE_NPX)
    monkeypatch.setattr(codegen_routes, "npx_command", lambda: [sys.executable, str(fake)])
    yield TestClient(make_app())
    codegen_routes._reset_for_tests()


def wait_done(client, sid, limit=20.0):
    t = time.monotonic()
    while time.monotonic() - t < limit:
        r = client.get(f"/api/studio/exec/codegen/{sid}").json()
        if r["state"] != "running":
            return r
        time.sleep(0.05)
    raise AssertionError("still running")


def test_url_check():
    assert check_url(" https://example.com/login?next=/a&b=1 ") == "https://example.com/login?next=/a&b=1"
    assert check_url("http://localhost:3000/") == "http://localhost:3000/"
    for bad in ["", "example.com", "file:///etc/passwd", "javascript:alert(1)", "ftp://example.com/",
                "https://example.com/a b", "https://example.com/\"&calc", "https://example.com/`id`",
                "https://example.com/|x", "https://example.com/\nx", "https://user:pw@example.com/", "https:///nohost"]:
        with pytest.raises(HTTPException):
            check_url(bad)


def test_argument_list_has_the_url_as_one_argument():
    argv = codegen_argv(["/usr/bin/npx"], "https://example.com/?a=1&b=2", "/tmp/out.js")
    assert argv == ["/usr/bin/npx", "--yes", "playwright", "codegen", "--target", "javascript", "-o", "/tmp/out.js", "https://example.com/?a=1&b=2"]


def test_hints():
    assert "npx playwright install chromium" in hint_for("Executable doesn't exist at /a/b")
    assert hint_for("something else") == ""


def test_records_and_returns_the_script(client):
    r = client.post("/api/studio/exec/codegen", json={"url": "https://example.com/start"})
    assert r.status_code == 200, r.text
    done = wait_done(client, r.json()["id"])
    assert done["state"] == "done"
    assert "await page.goto(\"https://example.com/start\")" in done["script"]


def test_missing_browsers_says_what_to_run(client):
    sid = client.post("/api/studio/exec/codegen", json={"url": "https://example.com/no-browsers"}).json()["id"]
    done = wait_done(client, sid)
    assert done["state"] == "failed" and done["hint"] == codegen_routes.BROWSERS_HINT


def test_stop_ends_a_running_recorder(client):
    sid = client.post("/api/studio/exec/codegen", json={"url": "https://example.com/slow"}).json()["id"]
    time.sleep(0.3)
    assert client.get(f"/api/studio/exec/codegen/{sid}").json()["state"] == "running"
    r = client.post(f"/api/studio/exec/codegen/{sid}/stop").json()
    assert r["state"] == "failed"
    assert client.get("/api/studio/exec/codegen/nope").status_code == 404


def test_without_node(monkeypatch):
    monkeypatch.setattr(codegen_routes, "npx_command", lambda: None)
    c = TestClient(make_app())
    assert c.get("/api/studio/exec/codegen/check").json() == {"node": False, "hint": codegen_routes.NODE_HINT}
    r = c.post("/api/studio/exec/codegen", json={"url": "https://example.com/"})
    assert r.status_code == 400 and "nodejs.org" in r.json()["detail"]


def test_bad_url_is_refused_before_anything_runs(client):
    r = client.post("/api/studio/exec/codegen", json={"url": "file:///etc/passwd"})
    assert r.status_code == 400


def test_refused_in_public_mode(client, monkeypatch):
    monkeypatch.setenv("DEVVY_PUBLIC", "1")
    assert client.get("/api/studio/exec/codegen/check").status_code == 404
    assert client.post("/api/studio/exec/codegen", json={"url": "https://example.com/"}).status_code == 404


def test_public_server_never_serves_codegen_even_if_allowed():
    app = make_app()
    app.add_middleware(PublicGuard, allow=["exec", "pdf"], max_upload_mb=1, uploads_per_hour=0, trust_proxy=False)
    c = TestClient(app)
    assert c.post("/api/studio/exec/codegen", json={"url": "https://example.com/"}).status_code == 404
    assert c.get("/api/studio/exec/codegen/check").status_code == 404


def test_engine_needs_its_key():
    c = TestClient(EngineGuard(make_app(), key="k3y"), base_url="http://127.0.0.1:5000")
    assert c.get("/api/studio/exec/codegen/check").status_code == 401
    assert c.get("/api/studio/exec/codegen/check", headers={"X-Devvy-Key": "k3y"}).status_code == 200
