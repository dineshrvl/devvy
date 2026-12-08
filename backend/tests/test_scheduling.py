"""Schedules: persistence, next runs, missed runs, webhooks, the Pro gate, and where the scheduler runs."""
import asyncio
import json
from datetime import datetime, timedelta, timezone

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from engine_guard import EngineGuard
from public_guard import PublicGuard
from scheduling import routes, scheduler, store, timing

WF = {"id": "wf_1", "name": "Hello", "steps": [], "edges": []}


@pytest.fixture
def env(tmp_path, monkeypatch):
    monkeypatch.setenv("DEVVY_SCHEDULES_DB", str(tmp_path / "devvy.db"))
    monkeypatch.setenv("DEVVY_ENGINE_KEY", "k" * 32)
    monkeypatch.delenv("DEVVY_PUBLIC", raising=False)
    monkeypatch.delenv("DEVVY_ENGINE_REMOTE", raising=False)
    pro = {"on": True}
    monkeypatch.setattr(scheduler, "has_pro", lambda: pro["on"])
    calls = []

    async def fake_runner(s, inputs):
        calls.append((s["id"], inputs))
        return {"status": "done", "summary": "ok", "log": "ran"}

    clock = {"now": datetime(2026, 6, 1, 12, 0, tzinfo=timezone.utc)}
    sch = scheduler.Scheduler(runner=fake_runner, clock=lambda: clock["now"], pro=lambda: pro["on"])
    scheduler.set_instance(sch)
    app = FastAPI()
    app.include_router(routes.router, prefix="/api")
    app.include_router(routes.hooks_router, prefix="/api")
    yield dict(client=TestClient(app), sch=sch, calls=calls, pro=pro, clock=clock, app=app)
    scheduler.set_instance(None)


def job(**kw):
    return {"name": "Backup", "expression": "*/5 * * * *", "command": "echo hi", **kw}


# ---- timing ----

def test_next_runs_cron_interval_and_time_zones():
    t = datetime(2026, 3, 7, 17, 0, tzinfo=timezone.utc)
    assert timing.next_run("cron", t, expression="0 9 * * *", tz="UTC") == datetime(2026, 3, 8, 9, 0, tzinfo=timezone.utc)
    # 9:00 in New York across the DST change (8 March 2026): 14:00 UTC (EST), then 13:00 UTC (EDT).
    before = datetime(2026, 3, 7, 12, 0, tzinfo=timezone.utc)
    ny = timing.next_runs("cron", before, 2, expression="0 9 * * *", tz="America/New_York")
    assert ny == [datetime(2026, 3, 7, 14, 0, tzinfo=timezone.utc), datetime(2026, 3, 8, 13, 0, tzinfo=timezone.utc)]
    assert timing.next_run("interval", t, interval_minutes=90) == t + timedelta(minutes=90)
    assert timing.next_run("webhook", t) is None
    assert timing.next_run("cron", t, expression="*/30 * * * * *") == t + timedelta(seconds=30)  # seconds first
    assert timing.next_run("cron", t, expression="@hourly") == t + timedelta(hours=1)


def test_validation_messages():
    assert timing.validate("cron", "bad") is not None
    assert timing.validate("cron", "* * *") is not None
    assert timing.validate("cron", "@reboot") is not None
    assert timing.validate("cron", "0 9 * * MON-FRI", tz="Europe/Paris") is None
    assert "time zone" in timing.validate("cron", "* * * * *", tz="Mars/Base")
    assert timing.validate("interval", interval_minutes=0) is not None
    assert timing.validate("sometimes") is not None


# ---- persistence and the API ----

def test_cron_manager_api_shape_and_persistence(env):
    c = env["client"]
    r = c.post("/api/cron/create", json=job(description="nightly"))
    assert r.status_code == 200
    j = r.json()
    assert j["id"] and j["kind"] == "command" and j["enabled"] is True and j["createdAt"] and j["nextRun"]
    assert c.get("/api/cron/list").json()["jobs"][0]["name"] == "Backup"
    # Stored on disk: a fresh read of the database still has it.
    assert store.get_schedule(j["id"])["command"] == "echo hi"
    r = c.put(f"/api/cron/{j['id']}", json=job(name="Backup 2", expression="0 3 * * *"))
    assert r.json()["name"] == "Backup 2" and r.json()["createdAt"] == j["createdAt"]
    r = c.patch(f"/api/cron/{j['id']}/toggle")
    assert r.json()["enabled"] is False and r.json()["nextRun"] is None
    assert c.get(f"/api/cron/{j['id']}").status_code == 200
    assert c.delete(f"/api/cron/{j['id']}").json()["message"] == "Cron job deleted"
    assert c.get(f"/api/cron/{j['id']}").status_code == 404
    assert c.post("/api/cron/create", json=job(expression="nope")).status_code == 400
    assert c.post("/api/cron/create", json=job(command=" ")).status_code == 400


def test_workflow_schedule_keeps_only_plain_variables(env):
    c = env["client"]
    r = c.post("/api/cron/create", json={"name": "Report", "trigger": "interval", "intervalMinutes": 15, "workflow": WF,
                                          "workflowId": "wf_1", "inputs": {"city": "Paris"},
                                          "vars": [{"key": "BASE", "value": "x"}, {"key": "TOKEN", "value": "s", "secret": True}]})
    assert r.status_code == 200, r.text
    s = r.json()
    assert s["kind"] == "workflow" and s["workflowName"] == "Hello" and s["vars"] == [{"key": "BASE", "value": "x"}]
    assert c.get("/api/cron/list", params={"workflowId": "wf_1"}).json()["jobs"][0]["id"] == s["id"]
    assert c.get("/api/cron/list", params={"workflowId": "other"}).json()["jobs"] == []
    assert c.post("/api/cron/create", json={"name": "x", "kind": "workflow", "workflow": {"no": "steps"}}).status_code == 400


def test_preview(env):
    r = env["client"].post("/api/cron/preview", json={"expression": "0 9 * * *", "timezone": "UTC", "count": 3})
    assert len(r.json()["runs"]) == 3
    assert env["client"].post("/api/cron/preview", json={"expression": "x"}).status_code == 400


# ---- Pro gate ----

def test_workflow_schedules_and_webhooks_need_pro(env):
    env["pro"]["on"] = False
    c = env["client"]
    r = c.post("/api/cron/create", json={"name": "Report", "workflow": WF, "expression": "0 9 * * *"})
    assert r.status_code == 402 and r.json()["code"] == "pro_required" and r.json()["feature"] == "batch"
    assert c.post("/api/cron/create", json=job(trigger="webhook")).status_code == 402
    # A disabled workflow schedule can be kept; turning it on needs Pro.
    r = c.post("/api/cron/create", json={"name": "Report", "workflow": WF, "expression": "0 9 * * *", "enabled": False})
    assert r.status_code == 200
    assert c.patch(f"/api/cron/{r.json()['id']}/toggle").status_code == 402
    # The same rule for plain command jobs: enabled, they run by themselves, so they need Pro too ...
    assert c.post("/api/cron/create", json=job()).status_code == 402
    # ... and can be kept switched off and run by hand.
    off = c.post("/api/cron/create", json=job(enabled=False))
    assert off.status_code == 200
    assert c.post(f"/api/cron/{off.json()['id']}/run").status_code != 402


def test_one_pro_rule_for_saving_and_running():
    for kind in ({"kind": "command", "trigger": "cron"}, {"kind": "workflow", "trigger": "interval"}, {"kind": "command", "trigger": "webhook"}):
        s = {**kind, "enabled": True}
        assert scheduler.needs_pro(s) and scheduler.needs_pro(s, "schedule") and scheduler.needs_pro(s, "webhook")
        assert not scheduler.needs_pro(s, "manual")
        assert not scheduler.needs_pro({**s, "enabled": False})


def test_patch_schedule_updates_the_modified_time(env):
    c = env["client"]
    sid = c.post("/api/cron/create", json=job()).json()["id"]
    read = lambda: store._q(lambda con: con.execute("SELECT updated FROM devvy_schedules WHERE id = ?", (sid,)).fetchone()[0])
    before = read()
    import time as _t
    _t.sleep(0.01)
    store.patch_schedule(sid, lastStatus="done")
    assert read() > before


def test_automatic_runs_need_pro_but_run_now_is_free(env):
    c = env["client"]
    s = c.post("/api/cron/create", json=job()).json()
    env["pro"]["on"] = False
    run = env["sch"].start_run(store.get_schedule(s["id"]), "schedule")
    assert run["status"] == "skipped" and "Pro" in run["error"]

    async def go():
        r = env["sch"].start_run(store.get_schedule(s["id"]), "manual")
        await env["sch"].wait_idle()
        return r
    r = asyncio.run(go())
    assert r["status"] == "running"
    runs = c.get(f"/api/cron/{s['id']}/runs").json()["runs"]
    assert runs[0]["status"] == "done" and runs[0]["trigger"] == "manual"
    assert c.get(f"/api/cron/{s['id']}/runs/{runs[0]['id']}").json()["log"] == "ran"


# ---- the scheduler ----

def test_due_runs_fire_and_next_run_moves_on(env):
    c, sch, clock = env["client"], env["sch"], env["clock"]
    s = c.post("/api/cron/create", json=job(expression="*/5 * * * *")).json()
    # The route plans with the real clock; plan again with the test clock.
    sch.plan(store.get_schedule(s["id"]))
    assert store.get_schedule(s["id"])["nextRun"] == "2026-06-01T12:05:00Z"
    assert sch.tick() == 0

    async def at(t):
        clock["now"] = t
        n = sch.tick()
        await sch.wait_idle()
        return n
    assert asyncio.run(at(datetime(2026, 6, 1, 12, 5, 2, tzinfo=timezone.utc))) == 1
    assert env["calls"] == [(s["id"], None)]
    st = store.get_schedule(s["id"])
    assert st["nextRun"] == "2026-06-01T12:10:00Z" and st["lastStatus"] == "done"
    assert store.list_runs(s["id"])[0]["trigger"] == "schedule"


def test_missed_runs_catch_up_once_within_grace_else_skip(env):
    c, sch, clock = env["client"], env["sch"], env["clock"]
    a = c.post("/api/cron/create", json=job(name="A", expression="0 * * * *", graceMinutes=120)).json()
    b = c.post("/api/cron/create", json=job(name="B", expression="0 * * * *", graceMinutes=0)).json()
    for x in (a, b):
        sch.plan(store.get_schedule(x["id"]))  # next run 13:00
    # The computer was off from 12:30 to 14:30: three runs (13:00, 14:00) were missed.

    async def wake():
        clock["now"] = datetime(2026, 6, 1, 14, 30, tzinfo=timezone.utc)
        sch.tick()
        await sch.wait_idle()
    asyncio.run(wake())
    ra, rb = store.list_runs(a["id"]), store.list_runs(b["id"])
    assert len(ra) == 1 and ra[0]["trigger"] == "catch-up" and ra[0]["status"] == "done"
    assert len(rb) == 1 and rb[0]["status"] == "missed" and "grace" in rb[0]["summary"]
    assert len(env["calls"]) == 1
    assert store.get_schedule(a["id"])["nextRun"] == "2026-06-01T15:00:00Z"


def test_one_run_at_a_time(env):
    c, sch = env["client"], env["sch"]
    s = c.post("/api/cron/create", json=job()).json()

    async def go():
        gate = asyncio.Event()

        async def slow(_s, _i):
            await gate.wait()
            return {"status": "done"}
        sch.runner = slow
        first = sch.start_run(store.get_schedule(s["id"]), "manual")
        second = sch.start_run(store.get_schedule(s["id"]), "manual")
        gate.set()
        await sch.wait_idle()
        return first, second
    first, second = asyncio.run(go())
    assert first["status"] == "running" and second["status"] == "skipped"


def test_history_is_capped(env):
    s = env["client"].post("/api/cron/create", json=job()).json()
    for i in range(store.KEEP_RUNS + 5):
        store.put_run({"id": f"r{i}", "scheduleId": s["id"], "startedTs": 1000 + i, "status": "done", "log": "x"})
    runs = store.list_runs(s["id"])
    assert len(runs) == store.KEEP_RUNS and runs[0]["id"] == f"r{store.KEEP_RUNS + 4}" and "log" not in runs[0]


# ---- webhooks ----

def test_webhook_token(env):
    c = env["client"]
    s = c.post("/api/cron/create", json={"name": "Hook", "trigger": "webhook", "workflow": WF}).json()
    url = s["webhookUrl"]
    sid, token = url.split("/")[-2:]
    assert len(token) >= 43  # 32 random bytes, base64url
    assert "webhookToken" not in s
    assert c.post(f"/api/hooks/{sid}/{'x' * 43}").status_code == 404
    assert c.post(f"/api/hooks/nope/{token}").status_code == 404
    assert c.get(url).status_code == 405
    r = c.post(url, json={"city": "Oslo"})
    assert r.status_code == 202 and r.json()["status"] == "running"
    # Rotating makes the old URL stop working.
    new = c.post(f"/api/cron/{sid}/webhook/rotate").json()["webhookUrl"]
    assert new != url and c.post(url).status_code == 404
    c.patch(f"/api/cron/{sid}/toggle")
    assert c.post(new).status_code == 409


def test_webhook_needs_pro_at_run_time(env):
    c = env["client"]
    s = c.post("/api/cron/create", json={"name": "Hook", "trigger": "webhook", "workflow": WF}).json()
    env["pro"]["on"] = False
    assert c.post(s["webhookUrl"]).status_code == 402


# ---- where things run ----

def test_nothing_runs_without_the_engine_key(env, monkeypatch):
    c = env["client"]
    s = c.post("/api/cron/create", json={"name": "Hook", "trigger": "webhook", "workflow": WF}).json()
    monkeypatch.delenv("DEVVY_ENGINE_KEY")
    assert scheduler.executes() is False
    assert c.post(s["webhookUrl"]).status_code == 404
    assert c.post(f"/api/cron/{s['id']}/run").status_code == 409
    st = c.get("/api/cron/status").json()
    assert st["executes"] is False and "desktop app" in st["message"]


def test_scheduler_never_runs_in_public_mode(env, monkeypatch):
    monkeypatch.setenv("DEVVY_PUBLIC", "1")
    assert scheduler.executes() is False
    import scheduling
    started = []
    monkeypatch.setattr(scheduler.Scheduler, "start", lambda self: started.append(1))
    app, api = FastAPI(), __import__("fastapi").APIRouter(prefix="/api")
    scheduling.install(app, api)
    app.include_router(api)
    with TestClient(app):
        pass
    assert started == []
    monkeypatch.delenv("DEVVY_PUBLIC")
    with TestClient(app):
        pass
    assert started == [1]


def test_public_guard_hides_schedules_and_webhooks(env):
    app = PublicGuard(env["app"], allow=["pdf"], max_upload_mb=1, uploads_per_hour=0)
    c = TestClient(app)
    for method, path in [("GET", "/api/cron/list"), ("POST", "/api/cron/create"), ("GET", "/api/cron/status"),
                         ("POST", "/api/hooks/a/b"), ("POST", "/api/cron/x/run")]:
        r = c.request(method, path, json={}) if method == "POST" else c.get(path)
        assert r.status_code == 404, path


# ---- the engine guard: webhooks and the remote runner ----

async def _ok(scope, receive, send):
    await send({"type": "http.response.start", "status": 200, "headers": []})
    await send({"type": "http.response.body", "body": b"ok"})


def guard_call(path, method="GET", headers=None, host="127.0.0.1:5000", remote=False):
    sent = []
    hs = [(b"host", host.encode())] + [(k.lower().encode(), v.encode()) for k, v in (headers or {}).items()]

    async def send(m):
        sent.append(m)

    async def receive():
        return {"type": "http.request", "body": b""}
    asyncio.run(EngineGuard(_ok, key="s3cret-token", remote_mode=remote)({"type": "http", "path": path, "method": method, "headers": hs}, receive, send))
    return sent[0]["status"]


def test_engine_guard_lets_webhooks_through_to_their_own_check():
    assert guard_call("/api/hooks/abc/tok", method="POST") == 200
    assert guard_call("/api/hooks/abc/tok", method="GET") == 401
    assert guard_call("/api/hooks/abc/tok/x", method="POST") == 401
    assert guard_call("/api/hooks/../cron", method="POST") == 401
    assert guard_call("/api/cron/list") == 401
    assert guard_call("/api/hooks/abc/tok", method="POST", host="evil.example") == 421


def test_remote_runner_needs_the_token_everywhere_but_any_host():
    assert guard_call("/api/", host="runner.example.com", remote=True) == 401
    assert guard_call("/api/cron/list", host="runner.example.com", remote=True) == 401
    assert guard_call("/api/cron/list", host="runner.example.com", remote=True, headers={"Authorization": "Bearer s3cret-token"}) == 200
    assert guard_call("/api/cron/list", host="runner.example.com", remote=True, headers={"X-Devvy-Key": "s3cret-token"}) == 200
    assert guard_call("/api/cron/list", host="runner.example.com", remote=True, headers={"Authorization": "Bearer wrong"}) == 401
    assert guard_call("/api/hooks/a/b", method="POST", host="runner.example.com", remote=True) == 200
    assert guard_call("/api/cron/list", method="OPTIONS", host="runner.example.com", remote=True) == 200


def test_remote_runner_refuses_a_weak_token(monkeypatch, capsys):
    import engine
    monkeypatch.setenv("DEVVY_RUNNER_TOKEN", "short")
    assert engine.serve_remote("0.0.0.0", 8080) == 2
    assert "DEVVY_RUNNER_TOKEN" in capsys.readouterr().err


# ---- running a workflow without Node ----

def test_missing_node_gives_a_clear_error(monkeypatch):
    from scheduling import execute
    monkeypatch.setenv("DEVVY_NODE", "/nonexistent/node")
    res = asyncio.run(execute.run_workflow({"workflow": WF}))
    assert res["status"] == "failed" and res["error"] == execute.NODE_MISSING


def test_command_job_runs_in_a_shell(monkeypatch):
    from scheduling import execute
    monkeypatch.setenv("DEVVY_ENGINE_KEY", "secret-key")
    res = asyncio.run(execute.run_command({"command": "echo hello; echo \"key=$DEVVY_ENGINE_KEY\""}))
    assert res["status"] == "done" and "hello" in res["log"] and "secret-key" not in res["log"]
    res = asyncio.run(execute.run_command({"command": "exit 3"}))
    assert res["status"] == "failed" and res["exitCode"] == 3
