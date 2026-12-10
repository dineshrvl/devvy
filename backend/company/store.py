"""Each signed-in person's saved app data on the company server: the same items and rules as the local
engine's store (studio/store_routes.py: (ns, key) -> value with its change time, newer wins, deletions
kept as tombstones), kept per user in the company database (db.py `app_store`).

So the app syncs with the company server exactly as it does with the engine on the user's computer
(studio/src/platform/persist.ts): collections, favourites, recent tools, environments (secret values
excluded: the app never puts them in the store), settings, My Tools.

Limits: one value at most DEVVY_COMPANY_MAX_ITEM_MB (2 MB; larger ones are skipped and reported, as
the engine does with its own limit), and all of a person's items at most DEVVY_COMPANY_USER_QUOTA_MB.
"""
from __future__ import annotations

import json
from typing import Any, Dict, List, Tuple

from fastapi import HTTPException

from . import server

MAX_ITEM = 2 * 1024 * 1024


def read(uid: str, since: float) -> List[Dict[str, Any]]:
    rows = server().db.all("SELECT ns, key, value, updated, deleted FROM app_store WHERE user_id=? AND updated > ? ORDER BY updated", (uid, since))
    return [{"ns": ns, "key": k, "value": None if d else json.loads(v), "updated": u} for ns, k, v, u, d in rows]


def write(uid: str, items: List[Tuple[str, str, Any, float]]) -> Dict[str, Any]:
    srv = server()
    rows, skipped = [], []
    for ns, key, value, updated in items:
        text = None if value is None else json.dumps(value, separators=(",", ":"))
        if text is not None and len(text) > MAX_ITEM:
            skipped.append(f"{ns}/{key}")
            continue
        rows.append((ns, key, text, updated, 1 if value is None else 0))
    quota = srv.cfg.user_quota_mb * 1024 * 1024

    def go(con):
        saved = 0
        for ns, key, text, updated, deleted in rows:
            cur = con.execute(
                """INSERT INTO app_store (user_id, ns, key, value, updated, deleted) VALUES (?,?,?,?,?,?)
                   ON CONFLICT(user_id, ns, key) DO UPDATE SET value=excluded.value, updated=excluded.updated, deleted=excluded.deleted
                   WHERE excluded.updated > app_store.updated""", (uid, ns, key, text, updated, deleted))
            saved += cur.rowcount
        used = con.execute("SELECT COALESCE(SUM(LENGTH(value)), 0) FROM app_store WHERE user_id=?", (uid,)).fetchone()[0]
        if used > quota:
            raise HTTPException(413, {"message": f"Your saved data on the company server is over its {srv.cfg.user_quota_mb} MB limit. Remove some collections or tools.", "code": "quota"})
        return saved
    return {"saved": srv.db.tx(go), "skipped": skipped}
