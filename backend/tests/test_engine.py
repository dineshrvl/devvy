"""The local engine: only Devvy apps with the key get in; one engine per user, found through engine.json."""
import asyncio
import json
import os

import engine
from engine_guard import EngineGuard


async def _ok(scope, receive, send):
    await send({"type": "http.response.start", "status": 200, "headers": []})
    await send({"type": "http.response.body", "body": b"ok"})


def call(path, method="GET", headers=None, host="127.0.0.1:5000"):
    sent = []
    hs = [(b"host", host.encode())] + [(k.encode(), v.encode()) for k, v in (headers or {}).items()]
    scope = {"type": "http", "path": path, "method": method, "headers": hs}

    async def send(m):
        sent.append(m)

    async def receive():
        return {"type": "http.request", "body": b""}

    asyncio.run(EngineGuard(_ok, key="s3cret")(scope, receive, send))
    return sent[0]["status"], (json.loads(sent[1]["body"]) if sent[0]["status"] != 200 else None)


def test_health_and_preflight_need_no_key():
    assert call("/api/")[0] == 200
    assert call("/api/studio/pdf/compress", method="OPTIONS")[0] == 200


def test_everything_else_needs_the_key():
    status, body = call("/api/studio/shell/run", method="POST")
    assert status == 401 and body["code"] == "engine_key_required"
    assert call("/api/studio/shell/run", method="POST", headers={"x-devvy-key": "wrong"})[0] == 401
    assert call("/api/studio/shell/run", method="POST", headers={"X-Devvy-Key": "s3cret"})[0] == 200


def test_other_hosts_are_refused_even_with_the_key():
    assert call("/api/license/status", headers={"x-devvy-key": "s3cret"}, host="evil.example:5000")[0] == 421
    assert call("/api/", host="rebind.example")[0] == 421
    assert call("/api/license/status", headers={"x-devvy-key": "s3cret"}, host="localhost:1")[0] == 200


def test_engine_json_is_private_and_only_names_a_live_engine(tmp_path, monkeypatch):
    monkeypatch.setenv("DEVVY_DATA_DIR", str(tmp_path))
    info = {"url": "http://127.0.0.1:1", "port": 1, "key": "k", "pid": os.getpid(), "owner": "desktop"}
    engine.write_info(info)
    path = tmp_path / "engine.json"
    if os.name != "nt":
        assert (path.stat().st_mode & 0o777) == 0o600
    assert engine.read_info()["key"] == "k"
    engine.write_info({**info, "pid": 2 ** 22 + 12345})  # not running
    assert engine.read_info() is None
    engine.remove_info(os.getpid())  # not ours: left alone
    assert path.exists()
    engine.remove_info(2 ** 22 + 12345)
    assert not path.exists()


def test_a_leftover_engine_json_whose_engine_does_not_answer_is_not_trusted():
    assert engine.answers("http://127.0.0.1:1") is False
    assert engine.answers("https://example.com") is False


def test_programs_are_found_where_installers_put_them(tmp_path, monkeypatch):
    monkeypatch.setenv("PATH", "/usr/bin")
    engine.extend_path(tmp_path)
    path = os.environ["PATH"].split(os.pathsep)
    assert path[0] == "/usr/bin"  # PATH keeps priority
    assert str(tmp_path / "tools" / "bin") in path
    if os.name != "nt" and __import__("sys").platform != "darwin":
        assert "/usr/local/bin" in path
    engine.extend_path(tmp_path)  # idempotent
    assert os.environ["PATH"].split(os.pathsep).count(str(tmp_path / "tools" / "bin")) == 1
