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
