"""The app's saved data on this computer: collections, environments, history, workflows, settings.

Like Postman or Insomnia, the desktop app and the VS Code extension keep their data in a database
in the app's data folder (<data dir>/devvy.db, the same SQLite file as schedules), not only in the
window's own storage. Both share it, so the same collections and workflows appear in each, and
clearing the window's storage loses nothing.

The app keeps a fast copy in the window and writes every change here (studio/src/platform/persist.ts).
Each item is (namespace, key) -> value with the time it was changed; the newer change wins, and a
deletion is kept as a tombstone so it reaches the other copy too.

    GET  /api/studio/store?since=<ms>   every item changed after `since` (all of them without it)
    POST /api/studio/store              {items: [{ns, key, value | null, updated}]}: save the newer ones
    POST /api/studio/store/compact      rewrite the file so replaced values leave no trace in it

Secret variable values are not kept here: the app saves secret variables with their name and a
marker only, and their values go to the keychain (secrets_routes.py). Older versions saved them here
in plain text; after the app moves them out it calls /compact. Overwritten rows are zeroed as they are
replaced (secure_delete), and compact checkpoints the write-ahead log and runs VACUUM, so the old
pages are gone from the file too.

Engine only: refused on the public server (DEVVY_PUBLIC=1), which never keeps anyone's data, and
not on its allowlist (public_guard.py NEVER_PUBLIC).

On a company server (DEVVY_COMPANY_SERVER=1) the same two routes keep the signed-in person's own items
(company/store.py), so the apps sync with it as with the engine; /compact is not served there.
"""
from __future__ import annotations

import asyncio
import json
import sqlite3
import threading
from typing import Any, List, Optional

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

import company
from .exec_routes import refuse_public

router = APIRouter(prefix="/store", tags=["studio-store"])

MAX_ITEM = 20 * 1024 * 1024   # one value, as JSON text
MAX_BATCH = 2000
_lock = threading.Lock()


def _connect() -> sqlite3.Connection:
    from scheduling.store import db_path  # the engine's database file (<data dir>/devvy.db)
    path = db_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    con = sqlite3.connect(str(path), timeout=15)
    con.execute("PRAGMA journal_mode=WAL")
    con.execute("PRAGMA secure_delete=ON")   # replaced and deleted values are overwritten with zeros
    con.execute("""CREATE TABLE IF NOT EXISTS devvy_app_store (
        ns TEXT NOT NULL, key TEXT NOT NULL, value TEXT, updated REAL NOT NULL, deleted INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (ns, key))""")
    con.execute("CREATE INDEX IF NOT EXISTS devvy_app_store_by_time ON devvy_app_store (updated)")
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


def saved_values(sql_where: str, params: tuple = ()) -> List[Any]:
    """Values of saved items that match (decoded; a window's localStorage text is decoded once more).

    Read only, for the engine's own use (the secret stores look for what an older version kept in the
    keychain). Nothing when there is no database yet."""
    from scheduling.store import db_path
    path = db_path()
    if not path.exists():
        return []
    out: List[Any] = []
    try:
        con = sqlite3.connect(f"file:{path}?mode=ro", uri=True, timeout=5)
        try:
            rows = con.execute(f"SELECT value FROM devvy_app_store WHERE deleted=0 AND value IS NOT NULL AND ({sql_where})",
                               params).fetchall()
        finally:
            con.close()
    except sqlite3.Error:
        return []
    for (text,) in rows:
        try:
            v = json.loads(text)
            if isinstance(v, str) and v[:1] in "[{":
                v = json.loads(v)
        except ValueError:
            continue
        out.append(v)
    return out


class Item(BaseModel):
    ns: str = Field(min_length=1, max_length=40)
    key: str = Field(min_length=1, max_length=400)
    value: Optional[Any] = None       # None: deleted
    updated: float = Field(ge=0)      # milliseconds since 1970, set by the app when it changed


class Batch(BaseModel):
    items: List[Item] = Field(max_length=MAX_BATCH)


@router.get("")
async def read(request: Request, since: float = 0):
    refuse_public()
    if company.active():
        from company import store
        return {"items": await asyncio.to_thread(store.read, company.user_of(request)["id"], since)}

    def go(con):
        rows = con.execute("SELECT ns, key, value, updated, deleted FROM devvy_app_store WHERE updated > ? ORDER BY updated",
                           (since,)).fetchall()
        return [{"ns": ns, "key": k, "value": None if d else json.loads(v), "updated": u} for ns, k, v, u, d in rows]
    return {"items": _q(go)}


@router.post("")
async def write(b: Batch, request: Request):
    refuse_public()
    if company.active():
        from company import store
        uid = company.user_of(request)["id"]
        return await asyncio.to_thread(store.write, uid, [(it.ns, it.key, it.value, it.updated) for it in b.items])
    rows = []
    skipped = []
    for it in b.items:
        text = None if it.value is None else json.dumps(it.value, separators=(",", ":"))
        if text is not None and len(text) > MAX_ITEM:
            skipped.append(f"{it.ns}/{it.key}")
            continue
        rows.append((it.ns, it.key, text, it.updated, 1 if it.value is None else 0))

    def go(con):
        saved = 0
        for ns, key, text, updated, deleted in rows:
            # Keep whichever change is newer; an older write (from a copy that was offline) loses.
            cur = con.execute(
                """INSERT INTO devvy_app_store (ns, key, value, updated, deleted) VALUES (?,?,?,?,?)
                   ON CONFLICT(ns, key) DO UPDATE SET value=excluded.value, updated=excluded.updated, deleted=excluded.deleted
                   WHERE excluded.updated > devvy_app_store.updated""", (ns, key, text, updated, deleted))
            saved += cur.rowcount
        return saved
    return {"saved": _q(go), "skipped": skipped}


@router.post("/compact")
async def compact():
    """Leave no old copies of replaced values in the database file (after secrets moved out)."""
    refuse_public()
    if company.active():
        raise HTTPException(404, "Not found")

    def go():
        with _lock:
            con = _connect()
            try:
                con.execute("PRAGMA wal_checkpoint(TRUNCATE)")
                con.isolation_level = None
                con.execute("VACUUM")
                con.execute("PRAGMA wal_checkpoint(TRUNCATE)")
            finally:
                con.close()
    await asyncio.to_thread(go)
    return {"ok": True}
