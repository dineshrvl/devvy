"""The local engine: only Devvy apps with the key get in; one engine per user, found through engine.json."""
import asyncio
import json
import os
import time

import pytest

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
    monkeypatch.setenv("PATH", "/usr/bin:/opt/mine/bin")  # from a terminal: not only the system folders
    monkeypatch.setattr(engine, "login_shell_path", lambda timeout=4: pytest.fail("a terminal's PATH is kept as it is"))
    engine.extend_path(tmp_path)
    path = os.environ["PATH"].split(os.pathsep)
    assert path[0] == "/usr/bin"  # PATH keeps priority
    assert str(tmp_path / "tools" / "bin") in path
    if os.name != "nt" and __import__("sys").platform != "darwin":
        assert "/usr/local/bin" in path
    engine.extend_path(tmp_path)  # idempotent
    assert os.environ["PATH"].split(os.pathsep).count(str(tmp_path / "tools" / "bin")) == 1


@pytest.mark.skipif(os.name == "nt", reason="the Dock / Finder PATH is a macOS and Linux thing")
def test_opened_from_the_dock_the_login_shell_path_comes_first(tmp_path, monkeypatch):
    monkeypatch.setenv("PATH", "/usr/bin:/bin:/usr/sbin:/sbin")
    monkeypatch.setattr(engine, "login_shell_path", lambda timeout=4: ["/opt/homebrew/bin", "/usr/bin", "/bin"])
    engine.extend_path(tmp_path)
    path = os.environ["PATH"].split(os.pathsep)
    assert path[:3] == ["/opt/homebrew/bin", "/usr/bin", "/bin"]
    assert "/usr/sbin" in path and str(tmp_path / "tools" / "bin") in path


@pytest.mark.skipif(os.name == "nt", reason="the Dock / Finder PATH is a macOS and Linux thing")
def test_opened_from_the_dock_without_a_readable_shell_installs_come_first(tmp_path, monkeypatch):
    monkeypatch.setenv("PATH", "/usr/bin:/bin")
    monkeypatch.setattr(engine, "login_shell_path", lambda timeout=4: [])
    engine.extend_path(tmp_path)
    path = os.environ["PATH"].split(os.pathsep)
    assert path.index("/usr/local/bin") < path.index("/usr/bin")


def _fake_shell(tmp_path, monkeypatch, body, name="bash"):
    shell = tmp_path / name
    shell.write_text("#!/bin/sh\n" + body + "\n")
    shell.chmod(0o755)
    monkeypatch.setenv("SHELL", str(shell))
    return shell


@pytest.mark.skipif(os.name == "nt", reason="no login shell on Windows")
def test_the_login_shell_path_is_read_and_only_absolute_folders_are_kept(tmp_path, monkeypatch):
    _fake_shell(tmp_path, monkeypatch, "echo motd; printf '__DEVVY_PATH__/opt/a/bin:.:rel/bin::/opt/a/bin:/usr/bin__DEVVY_PATH__'")
    assert engine.login_shell_path() == ["/opt/a/bin", "/usr/bin"]


@pytest.mark.skipif(os.name == "nt", reason="no login shell on Windows")
def test_a_login_shell_that_hangs_is_stopped_with_what_it_started(tmp_path, monkeypatch):
    _fake_shell(tmp_path, monkeypatch, "sleep 30 &\nsleep 30")
    began = time.monotonic()
    assert engine.login_shell_path(timeout=0.5) == []
    assert time.monotonic() - began < 5


@pytest.mark.skipif(os.name == "nt", reason="no login shell on Windows")
def test_a_shell_that_is_not_a_known_program_is_never_run(tmp_path, monkeypatch):
    ran = tmp_path / "ran"
    _fake_shell(tmp_path, monkeypatch, f"touch {ran}", name="fish")
    assert engine.login_shell() is None and engine.login_shell_path() == []
    monkeypatch.setenv("SHELL", "bash -c 'touch " + str(ran) + "'")  # not a path: nothing is interpreted
    assert engine.login_shell() is None and engine.login_shell_path() == []
    monkeypatch.setenv("SHELL", "zsh")  # relative: not looked up
    assert engine.login_shell() is None
    assert not ran.exists()


def test_the_login_shell_is_not_asked_on_windows(monkeypatch):
    monkeypatch.setattr(engine.os, "name", "nt")
    monkeypatch.setattr(engine.subprocess, "Popen", lambda *a, **k: pytest.fail("no shell on Windows"))
    assert engine.login_shell_path() == []
