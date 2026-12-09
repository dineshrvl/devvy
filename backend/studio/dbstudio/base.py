"""What every Database Studio provider has in common: the provider interface, results and limits.

A provider wraps one open connection to one database server (or file). The routes (db_routes.py)
keep providers in sessions (sessions.py), run one statement at a time on each, and call `cancel()`
from another thread to stop a running statement.

The interface, for a new provider:

    class Provider:
        kind, label                      "postgres", "PostgreSQL"
        dialect                          how the app quotes names in "Copy as INSERT"
        def open(self)                   connect (raise DbError with the server's message)
        def close(self)                  close; must not raise
        def version(self) -> str         the server's version, for Test connection
        def children(self, path)         schema tree: [] -> databases, [db] -> schemas or tables, ...
        def statements(self, text)       the statements of what the user ran
        def is_read(self, stmt)          only reads (read-only connections allow nothing else)
        def needs_confirm(self, stmt)    why the statement needs a confirmation, or None
        def run(self, stmt, opts)        one statement -> a result (see `result()`)
        def cancel(self)                 stop the running statement (called from another thread)

Results are capped: at most `opts.limit` rows (the app's row limit, at most MAX_ROWS) and about
MAX_RESULT_BYTES of values; a provider reads rows as a stream and stops there, so a huge result never
reaches memory. Values are made JSON-safe by `jsonable` (big integers and decimals as text, bytes as
hex, dates as ISO text).
"""
from __future__ import annotations

import base64
import datetime as _dt
import decimal
import json
import math
import threading
import time
import uuid
from dataclasses import dataclass, field
from typing import Any, Callable, Dict, Iterable, Iterator, List, Optional, Sequence

from . import sqltext

DEFAULT_ROWS = 1000
MAX_ROWS = 100_000
MAX_RESULT_BYTES = 32 * 1024 * 1024
MAX_CELL_CHARS = 64 * 1024
MAX_BYTES_SHOWN = 4096
DEFAULT_TIMEOUT = 60.0
MAX_TIMEOUT = 3600.0
MAX_TREE = 2000           # nodes listed under one parent


class DbError(Exception):
    """A problem to show the user as it is (the server's own message where there is one)."""

    def __init__(self, message: str, status: int = 400, lost: bool = False):
        super().__init__(message)
        self.status = status
        # The connection itself failed (dropped, reset, server restarted): the session is reopened.
        self.lost = lost


class Cancelled(DbError):
    def __init__(self, message: str = "The query was cancelled."):
        super().__init__(message, 499)


@dataclass
class RunOpts:
    limit: int = DEFAULT_ROWS
    timeout: float = DEFAULT_TIMEOUT
    read_only: bool = False
    cancelled: threading.Event = field(default_factory=threading.Event)
    # Set by the routes' watchdog when the time limit passed (it then calls the provider's cancel()).
    timed_out: threading.Event = field(default_factory=threading.Event)

    @property
    def deadline(self) -> float:
        return time.monotonic() + self.timeout

    def stopped(self) -> "DbError":
        """The error for a statement that was interrupted: cancelled by the user, or over the time limit."""
        if self.timed_out.is_set() or not self.cancelled.is_set():
            return DbError(f"The query took longer than the time limit ({self.timeout:g} s) and was stopped. "
                           "Raise the time limit in the toolbar if it needs longer.", 408)
        return Cancelled()


def clamp_limit(n: Any) -> int:
    try:
        v = int(n)
    except (TypeError, ValueError):
        return DEFAULT_ROWS
    return DEFAULT_ROWS if v <= 0 else min(v, MAX_ROWS)


def clamp_timeout(t: Any) -> float:
    try:
        v = float(t)
    except (TypeError, ValueError):
        return DEFAULT_TIMEOUT
    if not math.isfinite(v) or v <= 0:
        return DEFAULT_TIMEOUT
    return min(v, MAX_TIMEOUT)


def jsonable(v: Any, depth: int = 0) -> Any:
    """A value the app can show and JSON can carry."""
    if v is None or isinstance(v, bool):
        return v
    if isinstance(v, int):
        return v if abs(v) <= 2 ** 53 else str(v)
    if isinstance(v, float):
        return v if math.isfinite(v) else str(v)
    if isinstance(v, str):
        return v if len(v) <= MAX_CELL_CHARS else v[:MAX_CELL_CHARS] + f"… ({len(v):,} characters)"
    if isinstance(v, decimal.Decimal):
        return str(v)
    if isinstance(v, (_dt.datetime, _dt.date, _dt.time)):
        return v.isoformat()
    if isinstance(v, _dt.timedelta):
        return str(v)
    if isinstance(v, uuid.UUID):
        return str(v)
    if isinstance(v, memoryview):
        v = v.tobytes()
    if isinstance(v, (bytes, bytearray)):
        b = bytes(v)
        shown = "\\x" + b[:MAX_BYTES_SHOWN].hex()
        return shown if len(b) <= MAX_BYTES_SHOWN else f"{shown}… ({len(b):,} bytes)"
    if depth > 20:
        return str(v)
    if isinstance(v, dict):
        return {str(k): jsonable(x, depth + 1) for k, x in v.items()}
    if isinstance(v, (list, tuple, set, frozenset)):
        return [jsonable(x, depth + 1) for x in v]
    return str(v)


def _size(v: Any) -> int:
    if v is None or isinstance(v, (bool, int, float)):
        return 8
    if isinstance(v, str):
        return len(v) + 2
    try:
        return len(json.dumps(v, default=str))
    except Exception:
        return 64


def collect(rows: Iterable[Sequence[Any]], opts: RunOpts, convert: Callable[[Any], Any] = jsonable) -> tuple:
    """Read rows from a stream up to the row limit or the size budget: (rows, truncated, why)."""
    out: List[List[Any]] = []
    size = 0
    it: Iterator = iter(rows)
    for row in it:
        if opts.cancelled.is_set():
            raise Cancelled()
        if len(out) >= opts.limit:
            return out, True, "limit"
        vals = [convert(x) for x in row]
        size += sum(_size(x) for x in vals)
        out.append(vals)
        if size > MAX_RESULT_BYTES:
            return out, True, "size"
    return out, False, ""


def result(columns: List[Dict[str, Any]], rows: List[List[Any]], *, statement: str, ms: float,
           truncated: bool = False, why: str = "", affected: Optional[int] = None, notice: str = "",
           kind: str = "rows") -> Dict[str, Any]:
    """One result set. kind: rows (a table), status (a statement that returns no rows), text."""
    msg = notice
    if truncated:
        lim = (f"Showing the first {len(rows):,} rows: the row limit. Raise it in the toolbar to see more."
               if why == "limit" else f"Showing the first {len(rows):,} rows: the result is larger than "
               f"{MAX_RESULT_BYTES // (1024 * 1024)} MB. Select fewer columns or rows.")
        msg = f"{msg} {lim}".strip()
    return {"kind": kind, "columns": columns, "rows": rows, "rowCount": len(rows), "truncated": truncated,
            "affected": affected, "statement": statement[:2000], "ms": round(ms, 1), "notice": msg}


def status_result(statement: str, ms: float, affected: Optional[int] = None, notice: str = "") -> Dict[str, Any]:
    return result([], [], statement=statement, ms=ms, affected=affected, notice=notice, kind="status")


def col(name: Any, type_: Any = "") -> Dict[str, Any]:
    return {"name": str(name), "type": str(type_ or "")}


def node(name: str, kind: str, *, detail: str = "", leaf: bool = False, path: Optional[List[str]] = None,
         **extra: Any) -> Dict[str, Any]:
    """One entry of the schema tree. kind: database, schema, table, view, column, collection, key, group."""
    n = {"name": name, "kind": kind, "detail": detail, "leaf": leaf}
    if path is not None:
        n["path"] = path
    n.update(extra)
    return n


class Provider:
    kind = ""
    label = ""
    dialect = "standard"
    hash_comments = False
    default_port = 0

    def __init__(self, cfg: Dict[str, Any], secret: Dict[str, str], address: Optional[tuple] = None):
        self.cfg = cfg
        self.secret = secret
        # Where to connect: the SSH tunnel's local end when there is one, else the configured host.
        self.address = address or (str(cfg.get("host") or "127.0.0.1").strip(), int(cfg.get("port") or self.default_port or 0))

    # lifecycle
    def open(self) -> None:
        raise NotImplementedError

    def close(self) -> None:
        pass

    def version(self) -> str:
        return ""

    # schema
    def children(self, path: List[str]) -> List[Dict[str, Any]]:
        return []

    # statements
    def statements(self, text: str) -> List[str]:
        return sqltext.split_statements(text, self.hash_comments)

    def is_read(self, stmt: str) -> bool:
        return sqltext.is_read(stmt, self.hash_comments)

    def needs_confirm(self, stmt: str) -> Optional[str]:
        return sqltext.destructive(stmt, self.hash_comments)

    def explain(self, stmt: str) -> str:
        return f"EXPLAIN {stmt}"

    def run(self, stmt: str, opts: RunOpts) -> Dict[str, Any]:
        raise NotImplementedError

    def cancel(self) -> None:
        pass


def b64(data: bytes) -> str:
    return base64.b64encode(data).decode("ascii")
