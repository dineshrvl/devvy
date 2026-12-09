"""GET /api/engine/status, POST /api/engine/stop, /restart and /free-memory (engine_routes.py)."""
import asyncio
import os
import subprocess
import sys
import time

import httpx
import pytest

import engine_routes
from engine_guard import EngineGuard

KEY = "k" * 32


@pytest.fixture
def app(monkeypatch, tmp_path):
    monkeypatch.setenv("DEVVY_DATA_DIR", str(tmp_path))
    monkeypatch.delenv("DEVVY_ENGINE_KEY", raising=False)
    monkeypatch.delenv("DEVVY_PUBLIC", raising=False)
    monkeypatch.delenv("DEVVY_ENGINE_REMOTE", raising=False)
    import server
    exits = []
    monkeypatch.setattr(engine_routes, "_exit", exits.append)
    # The answer goes out first; the engine ends 0.3 s later. Here: at once.
    monkeypatch.setattr(engine_routes, "_end", lambda code: engine_routes._exit(code))
    # The routes behind the engine guard, as engine.py runs them.
    return EngineGuard(server.app, key=KEY, pairing_on=False), exits


def req(app, method, path, headers=None):
    async def go():
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://127.0.0.1:5") as c:
            return await c.request(method, path, headers=headers or {})
    return asyncio.run(go())


def keyed(app_name=None):
    h = {"X-Devvy-Key": KEY}
    if app_name:
        h["X-Devvy-App"] = app_name
    return h


def test_status_needs_the_key(app):
    a, _ = app
    assert req(a, "GET", "/api/engine/status").status_code == 401
    assert req(a, "POST", "/api/engine/stop").status_code == 401
    assert req(a, "POST", "/api/engine/restart").status_code == 401


def test_status_reports_memory_helpers_and_what_is_open(app, monkeypatch):
    a, _ = app
    monkeypatch.setenv("DEVVY_ENGINE_OWNER", "vscode")
    monkeypatch.setenv("DEVVY_ENGINE_PARENT_PID", str(os.getpid()))
    helper = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(30)"])
    try:
        time.sleep(0.2)
        r = req(a, "GET", "/api/engine/status", keyed())
    finally:
        helper.kill()
        helper.wait()
    assert r.status_code == 200
    s = r.json()
    assert s["pid"] == os.getpid() and s["owner"] == "vscode" and s["watched"] is True
    assert s["version"] and s["uptime_s"] >= 0
    if sys.platform.startswith("linux") or sys.platform == "darwin":
        assert s["memory"]["engine"] > 10 * 1024 * 1024
        assert any(p["pid"] == helper.pid for p in s["processes"])
        assert s["memory"]["helpers"] > 0 and s["memory"]["total"] == s["memory"]["engine"] + s["memory"]["helpers"]
        assert s["helpers"] and s["helpers"][0]["count"] >= 1
    for k in ("mocks", "websockets", "grpc_streams", "media_jobs", "media_uploads", "models_loaded", "script_runs"):
        assert isinstance(s["open"][k], int)
    assert set(s["temp"]) >= {"path", "bytes", "files"}


def test_restart_only_by_the_app_that_started_the_engine(app, monkeypatch):
    a, exits = app
    monkeypatch.setenv("DEVVY_ENGINE_OWNER", "desktop")
    monkeypatch.setenv("DEVVY_ENGINE_PARENT_PID", str(os.getpid()))  # the desktop app is running
    r = req(a, "POST", "/api/engine/restart", keyed("vscode"))
    assert r.status_code == 409
    d = r.json()["detail"]
    assert d["code"] == "engine_owned" and d["owner"] == "desktop" and "desktop app" in d["detail"]
    assert exits == []
    r = req(a, "POST", "/api/engine/restart", keyed("desktop"))
    assert r.status_code == 200 and r.json()["restarting"] is True
    assert exits == [engine_routes.EXIT_RESTART]


def test_restart_of_an_engine_no_app_watches_explains_why_not(app, monkeypatch):
    a, exits = app
    monkeypatch.setenv("DEVVY_ENGINE_OWNER", "manual")
    monkeypatch.setenv("DEVVY_ENGINE_PARENT_PID", "0")
    r = req(a, "POST", "/api/engine/restart", keyed("web"))
    assert r.status_code == 409 and r.json()["detail"]["code"] == "not_watched"
    assert exits == []


def test_stop_by_another_app_is_refused_while_the_owner_runs(app, monkeypatch):
    a, exits = app
    monkeypatch.setenv("DEVVY_ENGINE_OWNER", "vscode")
    monkeypatch.setenv("DEVVY_ENGINE_PARENT_PID", str(os.getpid()))
    r = req(a, "POST", "/api/engine/stop", keyed("desktop"))
    assert r.status_code == 409 and "VS Code" in r.json()["detail"]["detail"]
    r = req(a, "POST", "/api/engine/stop", keyed("vscode"))
    assert r.status_code == 200
    # The owner's own stop: it is told not to start the engine again.
    assert exits == [engine_routes.EXIT_STOPPED]


def test_stop_when_no_app_watches(app, monkeypatch):
    a, exits = app
    monkeypatch.setenv("DEVVY_ENGINE_OWNER", "desktop")
    monkeypatch.setenv("DEVVY_ENGINE_PARENT_PID", str(2 ** 22 + 12345))  # the desktop app has gone
    r = req(a, "POST", "/api/engine/stop", keyed("web"))
    assert r.status_code == 200 and exits == [0]


def test_a_remote_runner_is_stopped_where_it_runs(app, monkeypatch):
    a, exits = app
    monkeypatch.setenv("DEVVY_ENGINE_REMOTE", "1")
    monkeypatch.delenv("DEVVY_ENGINE_OWNER", raising=False)
    assert req(a, "POST", "/api/engine/stop", keyed()).json()["detail"]["code"] == "remote"
    assert req(a, "POST", "/api/engine/restart", keyed()).json()["detail"]["code"] == "remote"
    assert exits == []


def test_paired_websites_see_status_but_cannot_stop_or_restart(app, monkeypatch):
    _, exits = app
    import server
    monkeypatch.setenv("DEVVY_ENGINE_OWNER", "manual")

    async def as_paired(scope, receive, send):
        scope["devvy_auth"] = "pair"
        return await server.app(scope, receive, send)

    assert req(as_paired, "GET", "/api/engine/status").status_code == 200
    assert req(as_paired, "POST", "/api/engine/free-memory").status_code == 200
    assert req(as_paired, "POST", "/api/engine/stop").status_code == 403
    assert req(as_paired, "POST", "/api/engine/restart").status_code == 403
    assert exits == []


def test_free_memory_unloads_idle_models(app):
    a, _ = app
    from studio import image_routes
    image_routes._sessions["u2net"] = object()
    image_routes._used["u2net"] = time.monotonic()
    r = req(a, "POST", "/api/engine/free-memory", keyed())
    assert r.status_code == 200
    assert "u2net" not in image_routes._sessions
    assert any("model" in f for f in r.json()["freed"])


def test_not_on_the_public_server():
    code = ("import os; os.environ['DEVVY_PUBLIC']='1'; import server; "
            "print(any(getattr(r, 'path', '').startswith('/api/engine') for r in server.app.routes))")
    out = subprocess.run([sys.executable, "-c", code], cwd=os.path.dirname(os.path.dirname(__file__)),
                         capture_output=True, text=True, timeout=120)
    assert out.stdout.strip().splitlines()[-1] == "False", out.stderr[-2000:]


def test_status_reports_cpu(app):
    a, _ = app
    s = req(a, "GET", "/api/engine/status", keyed()).json()
    assert set(s["cpu"]) == {"engine", "helpers", "total"} and s["cpu"]["total"] >= 0


def test_watching_the_engine_does_not_count_as_using_it(app, monkeypatch):
    a, _ = app
    monkeypatch.setattr(engine_routes, "_last_request", time.monotonic() - 1000)
    for path in ("/api/", "/api/engine/status", "/api/license/status"):
        req(engine_routes.ActivityMiddleware(a), "GET", path, keyed())
    assert engine_routes.idle_seconds() > 900
    req(engine_routes.ActivityMiddleware(a), "GET", "/api/studio/store", keyed())
    assert engine_routes.idle_seconds() < 5


def test_the_editors_ai_poll_is_not_use_but_ai_tool_calls_are(app, monkeypatch):
    # VS Code holds a poll open for AI tool requests all the time (ai_host.py): that alone must let the
    # engine stop when idle (extension/src/idleStop.ts), while an AI assistant's calls keep it running.
    a, _ = app
    monkeypatch.setattr(engine_routes, "_last_request", time.monotonic() - 1000)
    for path in ("/api/ai/host/poll", "/api/ai/host/reply"):
        req(engine_routes.ActivityMiddleware(a), "POST", path, keyed())
    assert engine_routes.idle_seconds() > 900
    req(engine_routes.ActivityMiddleware(a), "POST", "/mcp", keyed())
    assert engine_routes.idle_seconds() < 5


def test_a_long_request_counts_as_use_until_it_ends(monkeypatch):
    async def slow(scope, receive, send):
        monkeypatch.setattr(engine_routes, "_last_request", time.monotonic() - 1000)  # time passes during the call

    async def go():
        await engine_routes.ActivityMiddleware(slow)({"type": "http", "path": "/mcp"}, None, None)
    asyncio.run(go())
    assert engine_routes.idle_seconds() < 5


def test_an_idle_engine_lets_go_of_caches_once(monkeypatch):
    calls = []
    monkeypatch.setattr(engine_routes, "free_memory", lambda: calls.append(1))
    monkeypatch.setattr(engine_routes, "IDLE_RELEASE_S", 300)
    monkeypatch.setattr(engine_routes, "_released_at", None)
    monkeypatch.setattr(engine_routes, "_last_request", time.monotonic() - 10)
    assert engine_routes.release_if_idle() is False
    monkeypatch.setattr(engine_routes, "_last_request", time.monotonic() - 400)
    assert engine_routes.release_if_idle() is True
    assert engine_routes.release_if_idle() is False  # once per idle spell
    assert calls == [1]


def test_an_idle_scheduler_sleeps_until_the_next_run(monkeypatch, tmp_path):
    from datetime import datetime, timedelta, timezone
    monkeypatch.setenv("DEVVY_DATA_DIR", str(tmp_path))
    from scheduling import scheduler, store
    now = datetime(2026, 1, 1, tzinfo=timezone.utc)
    sch = scheduler.Scheduler(clock=lambda: now)
    sch.tick()
    assert sch.sleep_for() == scheduler.MAX_SLEEP_S  # no schedules: once a minute
    sch.next_due = now + timedelta(seconds=20)
    assert sch.sleep_for() == 20
    sch.next_due = now + timedelta(hours=2)
    assert sch.sleep_for() == scheduler.MAX_SLEEP_S
    sch.next_due = now - timedelta(seconds=1)
    assert sch.sleep_for() == scheduler.TICK_S
    before = store.changes()
    store.put_schedule({"id": "s1", "enabled": False})
    assert store.changes() == before + 1  # wakes the sleeping scheduler


def test_engine_server_wakes_once_a_second_not_ten_times(monkeypatch):
    """At idle the engine's own loop is the only thing running: it must not poll 10 times a second."""
    import uvicorn
    import engine

    server = engine.QuietServer(uvicorn.Config(lambda *a: None))
    assert isinstance(server, uvicorn.Server)
    sleeps, ticks = [], []

    async def fake_sleep(s):
        sleeps.append(s)

    async def on_tick(counter):
        ticks.append(counter)
        return len(ticks) > 3

    monkeypatch.setattr(asyncio, "sleep", fake_sleep)
    server.on_tick = on_tick
    asyncio.run(server.main_loop())
    assert sleeps == [engine.TICK_S] * 3 and engine.TICK_S >= 1.0
    # Every tick refreshes the Date header (uvicorn does that when counter % 10 == 0).
    assert all(c % 10 == 0 for c in ticks)
