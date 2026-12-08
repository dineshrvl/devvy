"""Collections on the engine (collections_routes.py): plain sqlite3 on the engine's database file."""
import sqlite3

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient


@pytest.fixture
def env(monkeypatch, tmp_path):
    monkeypatch.setenv("APP_MODE", "desktop")
    monkeypatch.setenv("DATABASE_URL", f"sqlite+aiosqlite:///{tmp_path}/devvy.db")
    monkeypatch.delenv("DEVVY_SCHEDULES_DB", raising=False)
    from collections_routes import router
    app = FastAPI()
    app.include_router(router, prefix="/api")
    return TestClient(app), tmp_path / "devvy.db"


def test_only_on_the_desktop_engine(env, monkeypatch):
    c, _ = env
    monkeypatch.setenv("APP_MODE", "web")
    assert c.get("/api/collections/list").status_code == 404  # the app then keeps collections on the device


def test_collections_folders_items(env):
    c, db = env
    assert c.get("/api/collections/list").json() == {"collections": []}
    col = c.post("/api/collections/create", json={"name": "API", "description": "d"}).json()
    assert col["name"] == "API" and col["description"] == "d" and col["created_at"]
    assert [x["id"] for x in c.get("/api/collections/list").json()["collections"]] == [col["id"]]

    top = c.post("/api/folders/create", json={"name": "top", "collection_id": col["id"], "parent_folder_id": None}).json()
    sub = c.post("/api/folders/create", json={"name": "sub", "collection_id": col["id"], "parent_folder_id": top["id"]}).json()
    other = c.post("/api/folders/create", json={"name": "other", "collection_id": col["id"], "parent_folder_id": None}).json()
    assert {f["name"] for f in c.get(f"/api/folders/list/{col['id']}").json()["folders"]} == {"top", "sub", "other"}

    item = {"name": "Get", "description": "", "tool_id": "rest", "tool_data": {"url": "https://x", "n": [1]},
            "collection_id": col["id"], "folder_id": sub["id"]}
    it = c.post("/api/saved-items/create", json=item).json()
    assert it["tool_data"] == {"url": "https://x", "n": [1]} and it["folder_id"] == sub["id"]
    assert c.get(f"/api/saved-items/{it['id']}").json()["tool_data"] == item["tool_data"]
    up = c.put(f"/api/saved-items/{it['id']}", json={**item, "name": "Get 2", "tool_data": {"v": 2}}).json()
    assert up["name"] == "Get 2" and up["tool_data"] == {"v": 2} and up["created_at"] == it["created_at"]
    keep = c.post("/api/saved-items/create", json={**item, "name": "Keep", "folder_id": other["id"]}).json()
    assert len(c.get(f"/api/saved-items/list/{col['id']}").json()["items"]) == 2

    # Deleting a folder removes its sub-folders and the items in them, nothing else.
    assert c.delete(f"/api/folders/{top['id']}").status_code == 200
    assert [f["id"] for f in c.get(f"/api/folders/list/{col['id']}").json()["folders"]] == [other["id"]]
    assert [i["id"] for i in c.get(f"/api/saved-items/list/{col['id']}").json()["items"]] == [keep["id"]]
    assert c.get(f"/api/saved-items/{it['id']}").status_code == 404
    assert c.delete(f"/api/folders/{top['id']}").status_code == 404

    assert c.delete(f"/api/saved-items/{keep['id']}").status_code == 200
    assert c.delete(f"/api/saved-items/{keep['id']}").status_code == 404

    # Deleting a collection removes its folders and items.
    c.post("/api/saved-items/create", json={**item, "folder_id": None})
    assert c.delete(f"/api/collections/{col['id']}").status_code == 200
    assert c.delete(f"/api/collections/{col['id']}").status_code == 404
    con = sqlite3.connect(db)
    assert [con.execute(f"SELECT COUNT(*) FROM {t}").fetchone()[0] for t in ("collections", "folders", "saved_items")] == [0, 0, 0]


def test_reads_collections_saved_by_earlier_versions(env):
    """Rows as the old SQLAlchemy layer wrote them (same tables, naive UTC timestamps, JSON text)."""
    c, db = env
    c.get("/api/collections/list")  # creates the tables
    con = sqlite3.connect(db)
    con.execute("INSERT INTO collections VALUES ('c1', 'desktop-user', 'Old', '', '2025-03-01 10:20:30.123456')")
    con.execute("INSERT INTO folders VALUES ('f1', 'desktop-user', 'c1', 'F', NULL, '2025-03-01 10:20:31.000000')")
    con.execute("""INSERT INTO saved_items VALUES ('i1', 'desktop-user', 'c1', 'f1', 'I', 'rest', '{"a": [1, 2]}', '2025-03-01 10:20:32.000000')""")
    con.commit()
    assert c.get("/api/collections/list").json()["collections"] == [
        {"id": "c1", "user_id": "desktop-user", "name": "Old", "description": "", "created_at": "2025-03-01T10:20:30.123456"}]
    assert c.get("/api/folders/list/c1").json()["folders"][0]["created_at"] == "2025-03-01T10:20:31"
    items = c.get("/api/saved-items/list/c1").json()["items"]
    assert items[0]["tool_data"] == {"a": [1, 2]} and "data" not in items[0]


def test_rename_collection_and_folder(env):
    c, _ = env
    col = c.post("/api/collections/create", json={"name": "API", "description": "d"}).json()
    f = c.post("/api/folders/create", json={"name": "top", "collection_id": col["id"], "parent_folder_id": None}).json()
    r = c.put(f"/api/collections/{col['id']}/name", json={"name": "  Payments  "})
    assert r.status_code == 200 and r.json()["name"] == "Payments" and r.json()["description"] == "d"
    assert c.get("/api/collections/list").json()["collections"][0]["name"] == "Payments"
    assert c.put(f"/api/folders/{f['id']}/name", json={"name": "Refunds"}).json()["name"] == "Refunds"
    assert c.get(f"/api/folders/list/{col['id']}").json()["folders"][0]["name"] == "Refunds"
    assert c.put(f"/api/folders/{f['id']}/name", json={"name": " "}).status_code == 400
    assert c.put("/api/collections/nope/name", json={"name": "x"}).status_code == 404
    assert c.put("/api/folders/nope/name", json={"name": "x"}).status_code == 404
