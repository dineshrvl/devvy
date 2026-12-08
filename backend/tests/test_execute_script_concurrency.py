"""The Shell Script Executor's /api/execute-script must not hold up the rest of the backend while a script runs."""
import asyncio
import time

import httpx
import pytest


@pytest.fixture
def app(monkeypatch, tmp_path):
    monkeypatch.setenv("DEVVY_DATA_DIR", str(tmp_path))
    monkeypatch.delenv("DEVVY_ENGINE_KEY", raising=False)
    monkeypatch.delenv("DEVVY_PUBLIC", raising=False)
    import server
    return server.app


def test_other_requests_are_answered_while_a_script_runs(app):
    async def go():
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://127.0.0.1") as c:
            t0 = time.perf_counter()
            script = asyncio.create_task(c.post("/api/execute-script", json={"script": "sleep 2; echo done"}))
            await asyncio.sleep(0.3)
            health = await c.get("/api/")
            waited = time.perf_counter() - t0
            r = await script
            return health.status_code, waited, r
    status, waited, r = asyncio.run(go())
    assert status == 200
    assert waited < 1.5, f"the health check was answered {waited:.1f}s after the script started"
    assert r.status_code == 200 and r.json()["output"].strip() == "done"


def test_stop_ends_the_running_script_and_what_it_started(app, tmp_path):
    marker = tmp_path / "still-running"
    script = f"(sleep 3; touch {marker}) & sleep 30; echo never"

    async def go():
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://127.0.0.1") as c:
            t0 = time.perf_counter()
            run = asyncio.create_task(c.post("/api/execute-script", json={"script": script, "runId": "run-abc"}))
            await asyncio.sleep(0.5)
            other = await c.post("/api/execute-script/stop", json={"runId": "someone-else"})
            stop = await c.post("/api/execute-script/stop", json={"runId": "run-abc"})
            r = await run
            return other.json(), stop.json(), r, time.perf_counter() - t0
    other, stop, r, took = asyncio.run(go())
    assert other == {"stopped": False}
    assert stop == {"stopped": True}
    assert r.status_code == 200
    body = r.json()
    assert body["stopped"] is True and "never" not in body["output"]
    assert took < 5
    time.sleep(3.5)
    assert not marker.exists(), "a process the script started in the background kept running after Stop"


def test_a_script_that_fails_still_reports_its_exit_code(app):
    async def go():
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://127.0.0.1") as c:
            return await c.post("/api/execute-script", json={"script": "echo out; echo err >&2; exit 3"})
    r = asyncio.run(go())
    assert r.status_code == 200
    body = r.json()
    assert body["exitCode"] == 3 and body["stopped"] is False
    assert body["output"].startswith("out") and "--- STDERR ---\nerr" in body["output"]
