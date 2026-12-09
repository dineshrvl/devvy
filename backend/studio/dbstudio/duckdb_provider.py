"""DuckDB: a .duckdb file, or SQL over CSV, JSON, Parquet and Excel files on this computer.

DuckDB (16 to 25 MB per platform) is not part of the engine: it is an add-on the engine downloads,
checks and keeps the first time it is needed (addons.py); until then a connection answers 424 and the
app offers the download.

Files chosen under "Query files" become views named after the file (orders.csv -> orders), so
`SELECT * FROM orders` works at once. Excel sheets are read with openpyxl (already in the engine)
into a private temporary CSV, because DuckDB's own Excel reader is an extension it would download.

Read-only: a database file is opened read_only=True. Queries over files run in an in-memory database;
there the engine's statement check is the guard. Statements that return rows are read as a stream
and stop at the row limit (a SELECT is wrapped in LIMIT so DuckDB stops producing rows too).
"""
from __future__ import annotations

import csv
import os
import re
import shutil
import tempfile
import time
from pathlib import Path
from typing import Any, Dict, List, Optional

from . import sqltext
from .base import DbError, RunOpts, node
from .dbapi import DbApiProvider

READERS = {".csv": "read_csv_auto", ".tsv": "read_csv_auto", ".txt": "read_csv_auto", ".json": "read_json_auto",
           ".ndjson": "read_json_auto", ".jsonl": "read_json_auto", ".parquet": "read_parquet"}
EXCEL = {".xlsx", ".xlsm"}
WRAPPABLE = {"select", "with", "values", "from", "table"}


def _q(name: str) -> str:
    return '"' + name.replace('"', '""') + '"'


def _lit(s: str) -> str:
    return "'" + s.replace("'", "''") + "'"


def view_name(path: str, taken: set) -> str:
    base = re.sub(r"[^A-Za-z0-9_]+", "_", Path(path).stem).strip("_").lower() or "file"
    if base[0].isdigit():
        base = f"t_{base}"
    name, i = base, 2
    while name in taken:
        name, i = f"{base}_{i}", i + 1
    taken.add(name)
    return name


def excel_to_csv(src: Path, dest_dir: Path) -> List[tuple]:
    """Each sheet of a workbook as a CSV file: [(sheet name, csv path)]."""
    import openpyxl
    out = []
    wb = openpyxl.load_workbook(src, read_only=True, data_only=True)
    try:
        for i, ws in enumerate(wb.worksheets):
            dest = dest_dir / f"{src.stem}-{i}.csv"
            with open(dest, "w", newline="", encoding="utf-8") as f:
                w = csv.writer(f)
                for row in ws.iter_rows(values_only=True):
                    w.writerow(["" if v is None else v.isoformat() if hasattr(v, "isoformat") else v for v in row])
            out.append((ws.title, dest))
    finally:
        wb.close()
    return out


def load_duckdb():
    """DuckDB is an add-on (addons.py): the engine downloads it once, when it is first needed."""
    import addons
    try:
        return addons.require("duckdb")
    except addons.AddonMissing as e:
        raise DbError(str(e), 424)


class DuckDbProvider(DbApiProvider):
    kind = "duckdb"
    label = "DuckDB"

    def open(self) -> None:
        duckdb = self._duck = load_duckdb()
        raw = str(self.cfg.get("file") or "").strip()
        ro = bool(self.cfg.get("readOnly"))
        self._tmp: Optional[Path] = None
        self.views: List[Dict[str, str]] = []
        try:
            if raw:
                path = Path(os.path.expanduser(raw))
                if ro and not path.is_file():
                    raise DbError(f"The file {raw} was not found. A read-only connection cannot create it.")
                self.conn = duckdb.connect(str(path), read_only=ro)
            else:
                self.conn = duckdb.connect(":memory:")
            self._attach_files([str(f) for f in (self.cfg.get("files") or []) if str(f).strip()])
        except duckdb.Error as e:
            self.close()
            raise DbError(str(e))

    def _attach_files(self, files: List[str]) -> None:
        taken: set = set()
        for raw in files:
            p = Path(os.path.expanduser(raw.strip()))
            if not p.is_file():
                raise DbError(f"The file {raw} was not found.")
            ext = p.suffix.lower()
            if ext in EXCEL:
                if self._tmp is None:
                    self._tmp = Path(tempfile.mkdtemp(prefix="devvy-duck-"))
                try:
                    sheets = excel_to_csv(p, self._tmp)
                except Exception as e:
                    raise DbError(f"{p.name} could not be read as an Excel workbook: {e}")
                for sheet, csv_path in sheets:
                    name = view_name(f"{p.stem}_{sheet}" if len(sheets) > 1 else p.stem, taken)
                    self.conn.execute(f"CREATE VIEW {_q(name)} AS SELECT * FROM read_csv_auto({_lit(str(csv_path))})")
                    self.views.append({"name": name, "file": str(p), "sheet": sheet})
                continue
            reader = READERS.get(ext)
            if not reader:
                raise DbError(f"{p.name}: DuckDB here reads CSV, TSV, JSON, NDJSON, Parquet and Excel (.xlsx) files.")
            name = view_name(str(p), taken)
            self.conn.execute(f"CREATE VIEW {_q(name)} AS SELECT * FROM {reader}({_lit(str(p))})")
            self.views.append({"name": name, "file": str(p)})

    def close(self) -> None:
        super().close()
        tmp, self._tmp = getattr(self, "_tmp", None), None
        if tmp:
            shutil.rmtree(tmp, ignore_errors=True)

    def version(self) -> str:
        return f"DuckDB {self.conn.execute('SELECT version()').fetchone()[0]}"

    def run(self, stmt: str, opts: RunOpts) -> Dict[str, Any]:
        t0 = time.monotonic()
        cur = self._cur = self.conn.cursor()
        try:
            kw = sqltext.main_keyword(stmt)
            if kw in WRAPPABLE:
                try:
                    cur.execute(f"SELECT * FROM (\n{stmt}\n) LIMIT {opts.limit + 1}")
                except self._duck.ParserException:
                    cur.execute(stmt)
            else:
                cur.execute(stmt)
            return self.run_cursor(cur, stmt, opts, t0)
        except self._duck.Error as e:
            if opts.cancelled.is_set() or opts.timed_out.is_set() or isinstance(e, self._duck.InterruptException):
                raise opts.stopped()
            raise DbError(str(e))
        finally:
            self._cur = None
            try:
                cur.close()
            except Exception:
                pass

    def cancel(self) -> None:
        for c in (getattr(self, "_cur", None), self.conn):
            if c is not None:
                try:
                    c.interrupt()
                except Exception:
                    pass

    def children(self, path: List[str]) -> List[Dict[str, Any]]:
        c = self.conn.cursor()
        try:
            if not path:
                rows = c.execute("SELECT database_name, path FROM duckdb_databases() WHERE NOT internal ORDER BY database_name").fetchall()
                return [node(n, "database", detail=os.path.basename(p or "") or "memory") for n, p in rows]
            if len(path) == 1:
                rows = c.execute("SELECT DISTINCT schema_name FROM duckdb_schemas() WHERE database_name = ? AND NOT internal "
                                 "ORDER BY 1", [path[0]]).fetchall()
                names = [r[0] for r in rows] or ["main"]
                return [node(n, "schema") for n in names]
            if len(path) == 2:
                db, schema = path
                rows = c.execute("SELECT table_name, 'table' FROM duckdb_tables() WHERE database_name = ? AND schema_name = ? "
                                 "UNION ALL SELECT view_name, 'view' FROM duckdb_views() WHERE database_name = ? AND schema_name = ? "
                                 "AND NOT internal ORDER BY 1", [db, schema, db, schema]).fetchall()
                files = {v["name"]: v["file"] for v in self.views}
                return [node(n, k, detail=os.path.basename(files.get(n, ""))) for n, k in rows]
            db, schema, table = path[:3]
            rows = c.execute("SELECT column_name, data_type, is_nullable FROM information_schema.columns WHERE table_catalog = ? "
                             "AND table_schema = ? AND table_name = ? ORDER BY ordinal_position", [db, schema, table]).fetchall()
            pks = set()
            try:
                for (cols,) in c.execute("SELECT constraint_column_names FROM duckdb_constraints() WHERE database_name = ? AND "
                                         "schema_name = ? AND table_name = ? AND constraint_type = 'PRIMARY KEY'",
                                         [db, schema, table]).fetchall():
                    pks.update(cols or [])
            except Exception:
                pass
            return [node(n, "column", detail=t, leaf=True, pk=n in pks, notNull=nl == "NO") for n, t, nl in rows]
        finally:
            c.close()
