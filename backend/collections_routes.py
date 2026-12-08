"""Collections on the local engine: collections, folders and saved items (/api/collections, /api/folders,
/api/saved-items).

The app's Collections pane (studio/src/collections/store.ts) probes GET /api/collections/list and,
when the engine answers, keeps the user's collections here instead of in the window's IndexedDB.
They live in the engine's database file (<data dir>/devvy.db, the same file as schedules, see
scheduling/store.py), in the tables `collections`, `folders` and `saved_items` that the old
SQLAlchemy layer created, so collections saved by earlier versions are still there. Same table
layout, same row format (timestamps as "YYYY-MM-DD HH:MM:SS.ffffff" in UTC, item data as JSON text),
plain sqlite3 with a short connection per call.

Desktop only (APP_MODE=desktop, set by engine.py and launcher_desktop.py): anywhere else these routes
answer 404, and the app keeps collections on the device. Rows belong to the one desktop user.
"""
from __future__ import annotations

import json
import os
import sqlite3
import threading
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

DESKTOP_USER = "desktop-user"
_lock = threading.Lock()


class CollectionCreate(BaseModel):
    name: str
    description: str = ""


class FolderCreate(BaseModel):
    name: str
    collection_id: str
    parent_folder_id: Optional[str] = None


class Rename(BaseModel):
    name: str


class SavedItemCreate(BaseModel):
    name: str
    description: str = ""
    tool_id: str
    tool_data: dict
    collection_id: str
    folder_id: Optional[str] = None


def desktop_user() -> str:
    if os.environ.get("APP_MODE") != "desktop":
        raise HTTPException(status_code=404, detail="Not Found")
    return DESKTOP_USER


# ---- storage ----

def _connect() -> sqlite3.Connection:
    from scheduling.store import db_path  # the engine's database file (<data dir>/devvy.db)
    path = db_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    con = sqlite3.connect(str(path), timeout=15)
    con.row_factory = sqlite3.Row
    # The layout the SQLAlchemy models created (database/models_sqlite.py, now removed), kept as is.
    con.execute("""CREATE TABLE IF NOT EXISTS collections (
        id VARCHAR NOT NULL PRIMARY KEY, user_id VARCHAR NOT NULL, name VARCHAR NOT NULL,
        description TEXT, created_at DATETIME)""")
    con.execute("""CREATE TABLE IF NOT EXISTS folders (
        id VARCHAR NOT NULL PRIMARY KEY, user_id VARCHAR NOT NULL, collection_id VARCHAR NOT NULL,
        name VARCHAR NOT NULL, parent_folder_id VARCHAR, created_at DATETIME)""")
    con.execute("""CREATE TABLE IF NOT EXISTS saved_items (
        id VARCHAR NOT NULL PRIMARY KEY, user_id VARCHAR NOT NULL, collection_id VARCHAR NOT NULL,
        folder_id VARCHAR, name VARCHAR NOT NULL, tool_id VARCHAR NOT NULL, data JSON NOT NULL,
        created_at DATETIME)""")
    for table, col in (("collections", "user_id"), ("folders", "user_id"), ("folders", "collection_id"),
                       ("saved_items", "user_id"), ("saved_items", "collection_id"), ("saved_items", "folder_id")):
        con.execute(f"CREATE INDEX IF NOT EXISTS ix_{table}_{col} ON {table} ({col})")
    return con


def _q(fn):
    with _lock:
        con = _connect()
        try:
            out = fn(con)
            con.commit()
            return out
        finally:
            con.close()


def _now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S.%f")


def _iso(v: Any) -> Any:
    if not isinstance(v, str):
        return v
    try:
        return datetime.fromisoformat(v).isoformat()
    except ValueError:
        return v


def _row(r: sqlite3.Row) -> Dict[str, Any]:
    d = dict(r)
    if "created_at" in d:
        d["created_at"] = _iso(d["created_at"])
    if "data" in d:  # stored as `data`; the app calls it tool_data
        raw = d.pop("data")
        try:
            d["tool_data"] = json.loads(raw) if isinstance(raw, (str, bytes)) else raw
        except ValueError:
            d["tool_data"] = None
    return d


def _one(con: sqlite3.Connection, sql: str, args: tuple) -> Optional[Dict[str, Any]]:
    r = con.execute(sql, args).fetchone()
    return _row(r) if r else None


def _folder_tree(con: sqlite3.Connection, folder_id: str, user: str) -> List[str]:
    """The folder and every folder below it (stops on a cycle)."""
    root = con.execute("SELECT collection_id FROM folders WHERE id = ? AND user_id = ?", (folder_id, user)).fetchone()
    if not root:
        return []
    rows = con.execute("SELECT id, parent_folder_id FROM folders WHERE collection_id = ? AND user_id = ?",
                       (root["collection_id"], user)).fetchall()
    gone = {folder_id}
    grew = True
    while grew:
        grew = False
        for r in rows:
            if r["parent_folder_id"] in gone and r["id"] not in gone:
                gone.add(r["id"])
                grew = True
    return list(gone)


# ---- routes ----

router = APIRouter(tags=["collections"])


@router.post("/collections/create")
async def create_collection(body: CollectionCreate, user: str = Depends(desktop_user)):
    cid = str(uuid.uuid4())

    def run(con):
        con.execute("INSERT INTO collections (id, user_id, name, description, created_at) VALUES (?, ?, ?, ?, ?)",
                    (cid, user, body.name, body.description, _now()))
        return _one(con, "SELECT * FROM collections WHERE id = ?", (cid,))
    return _q(run)


@router.get("/collections/list")
async def list_collections(user: str = Depends(desktop_user)):
    rows = _q(lambda con: con.execute("SELECT * FROM collections WHERE user_id = ?", (user,)).fetchall())
    return {"collections": [_row(r) for r in rows]}


@router.delete("/collections/{collection_id}")
async def delete_collection(collection_id: str, user: str = Depends(desktop_user)):
    """Delete a collection with its folders and items."""
    def run(con):
        n = con.execute("DELETE FROM collections WHERE id = ? AND user_id = ?", (collection_id, user)).rowcount
        if n:
            con.execute("DELETE FROM saved_items WHERE collection_id = ? AND user_id = ?", (collection_id, user))
            con.execute("DELETE FROM folders WHERE collection_id = ? AND user_id = ?", (collection_id, user))
        return n
    if not _q(run):
        raise HTTPException(status_code=404, detail="Collection not found")
    return {"message": "Collection deleted"}


@router.put("/collections/{collection_id}/name")
async def rename_collection(collection_id: str, body: Rename, user: str = Depends(desktop_user)):
    name = body.name.strip()
    if not name:
        raise HTTPException(status_code=400, detail="A collection needs a name")

    def run(con):
        n = con.execute("UPDATE collections SET name = ? WHERE id = ? AND user_id = ?", (name, collection_id, user)).rowcount
        return _one(con, "SELECT * FROM collections WHERE id = ?", (collection_id,)) if n else None
    col = _q(run)
    if not col:
        raise HTTPException(status_code=404, detail="Collection not found")
    return col


@router.post("/folders/create")
async def create_folder(body: FolderCreate, user: str = Depends(desktop_user)):
    fid = str(uuid.uuid4())

    def run(con):
        con.execute("INSERT INTO folders (id, user_id, collection_id, name, parent_folder_id, created_at) VALUES (?, ?, ?, ?, ?, ?)",
                    (fid, user, body.collection_id, body.name, body.parent_folder_id, _now()))
        return _one(con, "SELECT * FROM folders WHERE id = ?", (fid,))
    return _q(run)


@router.get("/folders/list/{collection_id}")
async def list_folders(collection_id: str, user: str = Depends(desktop_user)):
    rows = _q(lambda con: con.execute("SELECT * FROM folders WHERE collection_id = ? AND user_id = ?", (collection_id, user)).fetchall())
    return {"folders": [_row(r) for r in rows]}


@router.delete("/folders/{folder_id}")
async def delete_folder(folder_id: str, user: str = Depends(desktop_user)):
    """Delete a folder, its sub-folders and every item in them."""
    def run(con):
        ids = _folder_tree(con, folder_id, user)
        if not ids:
            return 0
        marks = ",".join("?" * len(ids))
        con.execute(f"DELETE FROM saved_items WHERE user_id = ? AND folder_id IN ({marks})", (user, *ids))
        return con.execute(f"DELETE FROM folders WHERE user_id = ? AND id IN ({marks})", (user, *ids)).rowcount
    if not _q(run):
        raise HTTPException(status_code=404, detail="Folder not found")
    return {"message": "Folder deleted"}


@router.put("/folders/{folder_id}/name")
async def rename_folder(folder_id: str, body: Rename, user: str = Depends(desktop_user)):
    name = body.name.strip()
    if not name:
        raise HTTPException(status_code=400, detail="A folder needs a name")

    def run(con):
        n = con.execute("UPDATE folders SET name = ? WHERE id = ? AND user_id = ?", (name, folder_id, user)).rowcount
        return _one(con, "SELECT * FROM folders WHERE id = ?", (folder_id,)) if n else None
    f = _q(run)
    if not f:
        raise HTTPException(status_code=404, detail="Folder not found")
    return f


@router.post("/saved-items/create")
async def create_saved_item(body: SavedItemCreate, user: str = Depends(desktop_user)):
    """Save a tab to a collection. The table has no description column: it is not kept."""
    iid = str(uuid.uuid4())

    def run(con):
        con.execute("INSERT INTO saved_items (id, user_id, collection_id, folder_id, name, tool_id, data, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                    (iid, user, body.collection_id, body.folder_id, body.name, body.tool_id, json.dumps(body.tool_data), _now()))
        return _one(con, "SELECT * FROM saved_items WHERE id = ?", (iid,))
    return _q(run)


@router.get("/saved-items/list/{collection_id}")
async def list_saved_items(collection_id: str, user: str = Depends(desktop_user)):
    rows = _q(lambda con: con.execute("SELECT * FROM saved_items WHERE collection_id = ? AND user_id = ?", (collection_id, user)).fetchall())
    return {"items": [_row(r) for r in rows]}


@router.get("/saved-items/{item_id}")
async def get_saved_item(item_id: str, user: str = Depends(desktop_user)):
    item = _q(lambda con: _one(con, "SELECT * FROM saved_items WHERE id = ? AND user_id = ?", (item_id, user)))
    if not item:
        raise HTTPException(status_code=404, detail="Saved item not found")
    return item


@router.put("/saved-items/{item_id}")
async def update_saved_item(item_id: str, body: SavedItemCreate, user: str = Depends(desktop_user)):
    def run(con):
        n = con.execute("UPDATE saved_items SET name = ?, tool_id = ?, data = ?, collection_id = ?, folder_id = ? WHERE id = ? AND user_id = ?",
                        (body.name, body.tool_id, json.dumps(body.tool_data), body.collection_id, body.folder_id, item_id, user)).rowcount
        return _one(con, "SELECT * FROM saved_items WHERE id = ?", (item_id,)) if n else None
    item = _q(run)
    if not item:
        raise HTTPException(status_code=404, detail="Saved item not found")
    return item


@router.delete("/saved-items/{item_id}")
async def delete_saved_item(item_id: str, user: str = Depends(desktop_user)):
    if not _q(lambda con: con.execute("DELETE FROM saved_items WHERE id = ? AND user_id = ?", (item_id, user)).rowcount):
        raise HTTPException(status_code=404, detail="Saved item not found")
    return {"message": "Saved item deleted"}
