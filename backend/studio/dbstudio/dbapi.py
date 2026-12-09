"""Shared code for providers that speak Python's DB-API (SQLite, DuckDB, PostgreSQL, MySQL)."""
from __future__ import annotations

import time
from typing import Any, Callable, Dict, Iterator, List, Optional

from .base import Provider, RunOpts, col, collect, result, status_result


def fetch_stream(cur, batch: int = 500) -> Iterator[Any]:
    """Rows of a cursor, read a batch at a time (never fetchall)."""
    while True:
        rows = cur.fetchmany(batch)
        if not rows:
            return
        yield from rows


class DbApiProvider(Provider):
    conn: Any = None
    type_name: Callable[[Any], str] = staticmethod(lambda code: "" if code is None else str(code))

    def columns(self, description) -> List[Dict[str, Any]]:
        return [col(d[0], self.type_name(d[1])) for d in description or []]

    def run_cursor(self, cur, stmt: str, opts: RunOpts, t0: float, notice: str = "",
                   rows_iter: Optional[Iterator[Any]] = None) -> Dict[str, Any]:
        """The result of a statement that was just executed on `cur`."""
        if cur.description:
            cols = self.columns(cur.description)
            rows, truncated, why = collect(rows_iter if rows_iter is not None else fetch_stream(cur), opts)
            return result(cols, rows, statement=stmt, ms=(time.monotonic() - t0) * 1000, truncated=truncated, why=why,
                          notice=notice)
        n = getattr(cur, "rowcount", -1)
        return status_result(stmt, (time.monotonic() - t0) * 1000, affected=n if isinstance(n, int) and n >= 0 else None,
                             notice=notice)

    def close(self) -> None:
        c, self.conn = self.conn, None
        if c is not None:
            try:
                c.close()
            except Exception:
                pass
