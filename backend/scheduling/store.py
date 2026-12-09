"""Schedules and their run history, kept in SQLite.

The local engine keeps them in its database file (<data dir>/devvy.db, the DATABASE_URL the engine
sets), in two tables of its own. Each row holds the schedule or run as JSON, so new fields need no
migration. Plain sqlite3 with a short connection per call: the scheduler and the routes run in the
same event loop, and these calls are small.
"""
from __future__ import annotations

import json
import os
import sqlite3
import threading
import time
from pathlib import Path
from typing import Any, Dict, List, Optional

KEEP_RUNS = 20
MAX_LOG = 200_000
MAX_SUMMARY = 2_000

_lock = threading.Lock()


def _data_dir() -> Path:
    from connectors.paths import data_dir  # same convention as the rest of the engine
    return data_dir()


def db_path() -> Path:
    override = os.environ.get("DEVVY_SCHEDULES_DB")
    if override:
        return Path(override)
    url = os.environ.get("DATABASE_URL", "")
    for prefix in ("sqlite+aiosqlite:///", "sqlite:///"):
        if url.startswith(prefix):
            p = url[len(prefix):]
            if p and p != ":memory:":
                return Path(p)
    return _data_dir() / "devvy.db"


def _connect() -> sqlite3.Connection:
    path = db_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    con = sqlite3.connect(str(path), timeout=15)
    con.execute("CREATE TABLE IF NOT EXISTS devvy_schedules (id TEXT PRIMARY KEY, body TEXT NOT NULL, updated REAL NOT NULL)")
    con.execute("CREATE TABLE IF NOT EXISTS devvy_schedule_runs (id TEXT PRIMARY KEY, schedule_id TEXT NOT NULL, started REAL NOT NULL, body TEXT NOT NULL)")
    con.execute("CREATE INDEX IF NOT EXISTS devvy_schedule_runs_by_schedule ON devvy_schedule_runs (schedule_id, started)")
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


# ---- schedules ----

# Bumped by every change to a schedule, so the scheduler, which sleeps until the next run is due,
# wakes for a schedule added or changed meanwhile without reading the database (scheduler.loop).
_changes = 0


def changes() -> int:
    return _changes


def _changed() -> None:
    global _changes
    _changes += 1


def list_schedules() -> List[Dict[str, Any]]:
    rows = _q(lambda c: c.execute("SELECT body FROM devvy_schedules ORDER BY updated").fetchall())
    return [json.loads(r[0]) for r in rows]


def get_schedule(sid: str) -> Optional[Dict[str, Any]]:
    row = _q(lambda c: c.execute("SELECT body FROM devvy_schedules WHERE id = ?", (sid,)).fetchone())
    return json.loads(row[0]) if row else None


def put_schedule(s: Dict[str, Any]) -> Dict[str, Any]:
    _q(lambda c: c.execute("INSERT OR REPLACE INTO devvy_schedules (id, body, updated) VALUES (?, ?, ?)", (s["id"], json.dumps(s), time.time())))
    _changed()
    return s


def patch_schedule(sid: str, **patch) -> Optional[Dict[str, Any]]:
    """Change some fields without touching the rest (the scheduler and the routes both write)."""
    def fn(c):
        row = c.execute("SELECT body FROM devvy_schedules WHERE id = ?", (sid,)).fetchone()
        if not row:
            return None
        s = {**json.loads(row[0]), **patch}
        c.execute("UPDATE devvy_schedules SET body = ?, updated = ? WHERE id = ?", (json.dumps(s), time.time(), sid))
        return s
    out = _q(fn)
    _changed()
    return out


def delete_schedule(sid: str) -> bool:
    def fn(c):
        n = c.execute("DELETE FROM devvy_schedules WHERE id = ?", (sid,)).rowcount
        c.execute("DELETE FROM devvy_schedule_runs WHERE schedule_id = ?", (sid,))
        return n > 0
    out = _q(fn)
    _changed()
    return out


# ---- runs ----

def _trim(run: Dict[str, Any]) -> Dict[str, Any]:
    r = dict(run)
    if isinstance(r.get("log"), str) and len(r["log"]) > MAX_LOG:
        r["log"] = r["log"][:MAX_LOG // 2] + "\n... (log shortened) ...\n" + r["log"][-MAX_LOG // 2:]
    if isinstance(r.get("summary"), str) and len(r["summary"]) > MAX_SUMMARY:
        r["summary"] = r["summary"][:MAX_SUMMARY] + "..."
    return r


def put_run(run: Dict[str, Any], keep: int = KEEP_RUNS) -> Dict[str, Any]:
    run = _trim(run)

    def fn(c):
        c.execute("INSERT OR REPLACE INTO devvy_schedule_runs (id, schedule_id, started, body) VALUES (?, ?, ?, ?)",
                  (run["id"], run["scheduleId"], float(run.get("startedTs") or time.time()), json.dumps(run)))
        old = c.execute("SELECT id FROM devvy_schedule_runs WHERE schedule_id = ? ORDER BY started DESC LIMIT -1 OFFSET ?",
                        (run["scheduleId"], keep)).fetchall()
        if old:
            c.executemany("DELETE FROM devvy_schedule_runs WHERE id = ?", old)
    _q(fn)
    return run


def list_runs(sid: str, with_log: bool = False) -> List[Dict[str, Any]]:
    rows = _q(lambda c: c.execute("SELECT body FROM devvy_schedule_runs WHERE schedule_id = ? ORDER BY started DESC", (sid,)).fetchall())
    out = [json.loads(r[0]) for r in rows]
    if not with_log:
        for r in out:
            r.pop("log", None)
    return out


def get_run(sid: str, rid: str) -> Optional[Dict[str, Any]]:
    row = _q(lambda c: c.execute("SELECT body FROM devvy_schedule_runs WHERE schedule_id = ? AND id = ?", (sid, rid)).fetchone())
    return json.loads(row[0]) if row else None
