"""The app's saved data on this computer (studio/store_routes.py): newer change wins, deletions
travel as tombstones, reading since a time, size limit, and refused on the public server."""
import pytest
from fastapi import APIRouter, FastAPI
from fastapi.testclient import TestClient

from public_guard import PublicGuard
from studio import store_routes


def make_app():
    app = FastAPI()
    api = APIRouter(prefix="/api/studio")
    api.include_router(store_routes.router)
    app.include_router(api)
    return app


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("DATABASE_URL", f"sqlite+aiosqlite:///{tmp_path / 'devvy.db'}")
    monkeypatch.delenv("DEVVY_PUBLIC", raising=False)
    return TestClient(make_app())


def items(c, since=0):
    return {(i["ns"], i["key"]): i for i in c.get(f"/api/studio/store?since={since}").json()["items"]}


def test_newer_change_wins_and_deletes_are_kept(client):
    c = client
    col = {"folders": [], "requests": [{"id": "r1", "name": "Get users"}]}
    assert c.post("/api/studio/store", json={"items": [{"ns": "ls", "key": "devvy:rest:collection", "value": col, "updated": 1000}]}).json()["saved"] == 1
    assert items(c)[("ls", "devvy:rest:collection")]["value"] == col
    # An older write (a copy that was offline) does not overwrite a newer one.
    assert c.post("/api/studio/store", json={"items": [{"ns": "ls", "key": "devvy:rest:collection", "value": {"old": True}, "updated": 500}]}).json()["saved"] == 0
    assert items(c)[("ls", "devvy:rest:collection")]["value"] == col
    # A deletion is a tombstone, so it reaches the other copy.
    c.post("/api/studio/store", json={"items": [{"ns": "ls", "key": "devvy:rest:collection", "value": None, "updated": 2000}]})
    got = items(c)[("ls", "devvy:rest:collection")]
    assert got["value"] is None and got["updated"] == 2000
    # Reading since a time returns only what changed after it.
    c.post("/api/studio/store", json={"items": [{"ns": "wf.workflows", "key": "wf_1", "value": {"id": "wf_1"}, "updated": 3000}]})
    assert list(items(c, since=2500)) == [("wf.workflows", "wf_1")]


def test_limits(client, monkeypatch):
    monkeypatch.setattr(store_routes, "MAX_ITEM", 50)
    r = client.post("/api/studio/store", json={"items": [{"ns": "ls", "key": "big", "value": "x" * 100, "updated": 1}, {"ns": "ls", "key": "small", "value": "ok", "updated": 1}]}).json()
    assert r == {"saved": 1, "skipped": ["ls/big"]}
    assert client.post("/api/studio/store", json={"items": [{"ns": "", "key": "k", "value": 1, "updated": 1}]}).status_code == 422


def test_never_on_the_public_server(client, monkeypatch):
    monkeypatch.setenv("DEVVY_PUBLIC", "1")
    assert client.get("/api/studio/store").status_code == 404
    guarded = TestClient(PublicGuard(make_app(), allow=["store", "media"]))
    assert guarded.get("/api/studio/store").status_code in (403, 404)
