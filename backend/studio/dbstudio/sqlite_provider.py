"""SQLite: a database file on this computer (Python's own sqlite3 module, nothing to install).

Read-only connections open the file with mode=ro and PRAGMA query_only, so SQLite itself refuses
writes. Long statements stop at the time limit or on Cancel through a progress handler and interrupt().
"""
from __future__ import annotations

import os
import sqlite3
import time
from pathlib import Path
from typing import Any, Dict, List
from urllib.parse import quote

from .base import DbError, RunOpts, node
from .dbapi import DbApiProvider


def _q(name: str) -> str:
    return '"' + name.replace('"', '""') + '"'


class SqliteProvider(DbApiProvider):
    kind = "sqlite"
    label = "SQLite"

    def open(self) -> None:
        raw = str(self.cfg.get("file") or "").strip()
        if not raw:
            raise DbError("Choose the SQLite database file.")
        path = Path(os.path.expanduser(raw))
        if not path.is_file():
            raise DbError(f"The file {raw} was not found. Check the path, or choose the file again.")
        ro = bool(self.cfg.get("readOnly"))
        uri = f"file:{quote(str(path.resolve()))}?mode={'ro' if ro else 'rw'}"
        try:
            self.conn = sqlite3.connect(uri, uri=True, check_same_thread=False, isolation_level=None, timeout=5)
            self.conn.execute("PRAGMA schema_version").fetchone()  # fails here when it is not a database
            if ro:
                self.conn.execute("PRAGMA query_only = 1")
        except sqlite3.DatabaseError as e:
            self.close()
            raise DbError(f"{raw} could not be opened as a SQLite database: {e}")
        self._deadline = 0.0
        self._cancel = None

    def version(self) -> str:
        return f"SQLite {sqlite3.sqlite_version}"

    def explain(self, stmt: str) -> str:
        return f"EXPLAIN QUERY PLAN {stmt}"

    def _progress(self) -> int:
        if self._cancel is not None and self._cancel.is_set():
            return 1
        return 1 if self._deadline and time.monotonic() > self._deadline else 0

    def run(self, stmt: str, opts: RunOpts) -> Dict[str, Any]:
        t0 = time.monotonic()
        self._deadline, self._cancel = opts.deadline, opts.cancelled
        self.conn.set_progress_handler(self._progress, 20_000)
        try:
            cur = self.conn.cursor()
            try:
                cur.execute(stmt)
                return self.run_cursor(cur, stmt, opts, t0)
            finally:
                cur.close()
        except sqlite3.OperationalError as e:
            if "interrupted" in str(e):
                raise opts.stopped()
            raise DbError(str(e))
        except sqlite3.Error as e:
            raise DbError(str(e))
        finally:
            self.conn.set_progress_handler(None, 0)

    def cancel(self) -> None:
        if self.conn is not None:
            try:
                self.conn.interrupt()
            except Exception:
                pass

    def children(self, path: List[str]) -> List[Dict[str, Any]]:
        c = self.conn
        if not path:
            return [node(r[1], "database", detail=os.path.basename(r[2] or "") or ("memory" if r[1] == "temp" else ""))
                    for r in c.execute("PRAGMA database_list").fetchall()]
        db = path[0]
        if len(path) == 1:
            rows = c.execute(f"SELECT name, type FROM {_q(db)}.sqlite_master WHERE type IN ('table','view') "
                             "AND name NOT LIKE 'sqlite_%' ORDER BY type, name").fetchall()
            return [node(n, "view" if t == "view" else "table") for n, t in rows]
        table = path[1]
        fks = {r[3]: f"{r[2]}.{r[4]}" for r in c.execute(f"PRAGMA {_q(db)}.foreign_key_list({_q(table)})").fetchall()}
        out = []
        for cid, name, typ, notnull, _default, pk in c.execute(f"PRAGMA {_q(db)}.table_info({_q(table)})").fetchall():
            out.append(node(name, "column", detail=typ or "", leaf=True, pk=bool(pk), notNull=bool(notnull),
                            fk=fks.get(name, "")))
        return out
