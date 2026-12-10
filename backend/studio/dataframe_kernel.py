"""The Python side of DataFrame Studio and SQL on Files: runs cells and keeps their variables.

Two hosts run this same file:
- the engine (studio/dataframe_routes.py) starts it as a separate process with the engine's own
  Python, one per open screen, and talks to it over stdin/stdout, one JSON object per line;
- the web app loads it into Pyodide (Python compiled to WebAssembly) in a Web Worker
  (studio/src/tools/data/_py.worker.ts imports this file as text) and calls handle_json().

Requests ({"op": ...}):
  run     {code, maxRows, maxChars}   run a cell; the value of its last line is the result
  sql     {query, tables, maxRows}    DuckDB SQL; tables maps a view name to a file path
  export  {name, format, path}        write the DataFrame `name` to path as csv, json, jsonl, parquet or xlsx
  frames  {}                          the DataFrames that exist now, with their columns
  path    {paths}                     add-on folders to put first on sys.path (the engine)

Every answer has ok, stdout, stderr (each at most maxChars characters), error (a traceback without
this file's frames), result ({kind: table|text|none}) and frames. Tables carry at most maxRows rows,
with the total row count, so a large DataFrame is never sent whole.

Standard library only at import time: pandas and duckdb are imported when a request needs them.
"""
from __future__ import annotations

import ast
import importlib
import io
import json
import math
import os
import sys
import traceback
from contextlib import redirect_stderr, redirect_stdout

MAX_ROWS = 10_000          # rows of a result table sent back, at most
DEFAULT_ROWS = 1_000
MAX_CHARS = 200_000        # characters of stdout, stderr or a text result
CELL_CHARS = 2_000         # characters of one table cell

G: dict = {"__name__": "__devvy__"}
_duck = {"con": None, "views": {}}


def _need(name: str):
    """pandas or duckdb, imported when first needed. By a variable name, so the engine's base build
    (scripts/engine_layers.py) does not take them for packages the engine itself must hold: they are
    add-ons (addons.py), on sys.path only in this process."""
    return importlib.import_module(name)


class _Capped(io.StringIO):
    """stdout/stderr of a cell: keeps the first `limit` characters and notes that more was cut."""

    def __init__(self, limit: int):
        super().__init__()
        self.limit, self.cut = limit, False

    def write(self, s: str) -> int:
        room = self.limit - self.tell()
        if room <= 0:
            self.cut = True
            return len(s)
        if len(s) > room:
            self.cut = True
            super().write(s[:room])
        else:
            super().write(s)
        return len(s)

    def text(self) -> str:
        return self.getvalue() + ("\n[output cut: too long]" if self.cut else "")


def _cell(v, limit=CELL_CHARS):
    if v is None:
        return None
    if isinstance(v, bool):
        return v
    if isinstance(v, int):
        return v if abs(v) < 2 ** 53 else str(v)
    if isinstance(v, float):
        return v if math.isfinite(v) else None
    if isinstance(v, str):
        return v if len(v) <= limit else v[:limit] + "..."
    if type(v).__name__ in ("NAType", "NaTType"):
        return None
    try:
        if bool(v != v):  # NaN, NaT, pd.NA
            return None
    except Exception:
        pass
    if hasattr(v, "isoformat"):  # date, datetime, pandas Timestamp
        try:
            return v.isoformat()
        except Exception:
            pass
    if hasattr(v, "item") and type(v).__module__ == "numpy":  # numpy scalars
        try:
            return _cell(v.item(), limit)
        except Exception:
            pass
    if isinstance(v, (bytes, bytearray)):
        v = bytes(v).decode("utf-8", "replace")
    s = v if isinstance(v, str) else str(v)
    return s if len(s) <= limit else s[:limit] + "..."


def _is_frame(v) -> bool:
    t = type(v)
    return t.__name__ == "DataFrame" and t.__module__.startswith("pandas")


def _is_series(v) -> bool:
    t = type(v)
    return t.__name__ == "Series" and t.__module__.startswith("pandas")


def _table(df, max_rows: int) -> dict:
    pd = _need("pandas")
    idx = df.index
    # A meaningful index (named, several levels, or labels rather than row numbers) becomes columns;
    # plain row numbers, as after a sort or a filter, are left out.
    if idx.nlevels > 1 or any(n is not None for n in idx.names) or not pd.api.types.is_integer_dtype(idx.dtype):
        try:
            df = df.reset_index()
        except Exception:
            pass
    total = int(len(df))
    head = df.head(max_rows)
    cols = [str(c) for c in head.columns]
    dtypes = [str(t) for t in head.dtypes]
    rows = [[_cell(v) for v in r] for r in head.itertuples(index=False, name=None)]
    return {"kind": "table", "columns": cols, "dtypes": dtypes, "rows": rows, "total": total,
            "truncated": total > len(rows)}


def _frames() -> list:
    out = []
    for k, v in list(G.items()):
        if k.startswith("_") or not _is_frame(v):
            continue
        try:
            out.append({"name": k, "rows": int(v.shape[0]), "cols": int(v.shape[1]),
                        "columns": [{"name": str(c), "dtype": str(t)} for c, t in zip(v.columns, v.dtypes)]})
        except Exception:
            pass
    return out


def _result(value, max_rows: int, max_chars: int) -> dict:
    if value is None:
        return {"kind": "none"}
    if _is_series(value):
        value = value.to_frame()
    if _is_frame(value):
        return _table(value, max_rows)
    if type(value).__module__ == "numpy" and getattr(value, "ndim", None) == 0:
        value = value.item()  # np.int64(6) -> 6
    try:
        text = repr(value)
    except Exception as e:  # a broken __repr__
        text = f"<{type(value).__name__}: {e}>"
    cut = len(text) > max_chars
    return {"kind": "text", "text": text[:max_chars] + ("\n[cut: too long]" if cut else "")}


def _trace(limit: int) -> str:
    """The traceback of the current exception, starting in the user's code."""
    etype, err, tb = sys.exc_info()
    frames = [f for f in traceback.extract_tb(tb) if not f.filename.endswith("dataframe_kernel.py")
              and "devvy_kernel" not in f.filename]
    lines = ["Traceback (most recent call last):\n"] if frames else []
    lines += traceback.format_list(frames) + traceback.format_exception_only(etype, err)
    text = "".join(lines)
    return text[-limit:] if len(text) > limit else text


def _limits(req: dict):
    rows = req.get("maxRows")
    rows = DEFAULT_ROWS if not isinstance(rows, int) or rows <= 0 else min(rows, MAX_ROWS)
    chars = req.get("maxChars")
    chars = MAX_CHARS if not isinstance(chars, int) or chars <= 0 else min(chars, MAX_CHARS)
    return rows, chars


def run(req: dict) -> dict:
    code = str(req.get("code") or "")
    rows, chars = _limits(req)
    out, err = _Capped(chars), _Capped(chars)
    answer = {"ok": True, "error": "", "result": {"kind": "none"}}
    try:
        with redirect_stdout(out), redirect_stderr(err):
            tree = ast.parse(code, "<cell>", "exec")
            last = None
            if tree.body and isinstance(tree.body[-1], ast.Expr):
                last = ast.Expression(tree.body.pop().value)
            exec(compile(tree, "<cell>", "exec"), G)
            value = eval(compile(last, "<cell>", "eval"), G) if last is not None else None
            if value is not None:
                G["_"] = value
            answer["result"] = _result(value, rows, chars)
    except BaseException as e:  # SystemExit and KeyboardInterrupt too: the kernel keeps running
        if isinstance(e, SystemExit) and e.code in (None, 0):
            pass
        else:
            answer.update(ok=False, error=_trace(chars))
    answer.update(stdout=out.text(), stderr=err.text(), frames=_frames())
    return answer


def _q(name: str) -> str:
    return '"' + name.replace('"', '""') + '"'


def _lit(s: str) -> str:
    return "'" + s.replace("'", "''") + "'"


READERS = {".csv": "read_csv_auto", ".tsv": "read_csv_auto", ".txt": "read_csv_auto", ".json": "read_json_auto",
           ".jsonl": "read_json_auto", ".ndjson": "read_json_auto", ".parquet": "read_parquet"}


def sql(req: dict) -> dict:
    """DuckDB over files: each entry of `tables` becomes a view, then the query runs."""
    rows, chars = _limits(req)
    answer = {"ok": True, "error": "", "result": {"kind": "none"}, "stdout": "", "stderr": ""}
    try:
        duckdb = _need("duckdb")
        if _duck["con"] is None:
            _duck["con"] = duckdb.connect(":memory:")
        con = _duck["con"]
        tables = req.get("tables") or {}
        for name, path in tables.items():
            if _duck["views"].get(name) == path:
                continue
            ext = os.path.splitext(path)[1].lower()
            reader = READERS.get(ext)
            if not reader:
                raise ValueError(f"{os.path.basename(path)}: DuckDB reads CSV, TSV, JSON, JSON Lines and Parquet files.")
            con.execute(f"CREATE OR REPLACE VIEW {_q(name)} AS SELECT * FROM {reader}({_lit(path)})")
            _duck["views"][name] = path
        for gone in [n for n in _duck["views"] if n not in tables]:
            con.execute(f"DROP VIEW IF EXISTS {_q(gone)}")
            _duck["views"].pop(gone, None)
        cur = con.execute(str(req.get("query") or ""))
        desc = cur.description
        if not desc:
            answer["result"] = {"kind": "none"}
        else:
            got = cur.fetchmany(rows + 1)
            more = len(got) > rows
            got = got[:rows]
            answer["result"] = {"kind": "table", "columns": [str(d[0]) for d in desc],
                                "dtypes": [str(d[1]) for d in desc],
                                "rows": [[_cell(v) for v in r] for r in got],
                                "total": len(got) + (1 if more else 0), "truncated": more}
    except BaseException as e:
        answer.update(ok=False, error=str(e)[-chars:] or type(e).__name__)
    answer["frames"] = []
    return answer


def export(req: dict) -> dict:
    name, fmt, path = str(req.get("name") or ""), str(req.get("format") or "csv"), str(req.get("path") or "")
    try:
        df = G.get(name)
        if _is_series(df):
            df = df.to_frame()
        if not _is_frame(df):
            raise ValueError(f"There is no DataFrame called {name}.")
        if fmt == "csv":
            df.to_csv(path, index=False)
        elif fmt == "json":
            df.to_json(path, orient="records", date_format="iso", force_ascii=False, indent=2)
        elif fmt == "jsonl":
            df.to_json(path, orient="records", date_format="iso", force_ascii=False, lines=True)
        elif fmt == "parquet":
            df.to_parquet(path, index=False)
        elif fmt == "xlsx":
            df.to_excel(path, index=False)
        else:
            raise ValueError(f"Unknown format: {fmt}")
        return {"ok": True, "error": "", "path": path, "size": os.path.getsize(path)}
    except BaseException as e:
        return {"ok": False, "error": f"{type(e).__name__}: {e}"}


def add_paths(paths: list) -> None:
    """Add-on folders (addons.py) first on sys.path, and on Windows on the DLL search path."""
    for p in reversed([p for p in paths if isinstance(p, str) and p]):
        if p not in sys.path:
            sys.path.insert(0, p)
            if os.name == "nt" and hasattr(os, "add_dll_directory"):
                try:
                    os.add_dll_directory(p)
                except OSError:
                    pass
    importlib.invalidate_caches()


def handle(req: dict) -> dict:
    op = req.get("op")
    if op == "path":
        add_paths(req.get("paths") or [])
        return {"ok": True}
    if op == "run":
        return run(req)
    if op == "sql":
        return sql(req)
    if op == "export":
        return export(req)
    if op == "frames":
        return {"ok": True, "frames": _frames()}
    return {"ok": False, "error": f"Unknown request: {op}"}


def handle_json(text: str) -> str:
    """For Pyodide: a request as JSON in, the answer as JSON out."""
    return json.dumps(handle(json.loads(text)), default=str, allow_nan=False)


def main(paths: list) -> None:
    """The engine's kernel process: add-on folders first on sys.path, then one request per line."""
    add_paths(paths)
    # Answers go to the real stdout; anything else that writes to it (a C library, a stray print
    # outside a cell) goes to stderr instead, so it cannot break the protocol.
    proto = os.fdopen(os.dup(1), "w", encoding="utf-8")
    os.dup2(2, 1)
    sys.stdout = sys.stderr
    os.chdir(os.environ.get("DEVVY_DF_DIR") or os.getcwd())
    proto.write(json.dumps({"ok": True, "ready": True}) + "\n")
    proto.flush()
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            answer = handle(json.loads(line))
        except Exception as e:
            answer = {"ok": False, "error": f"Bad request: {e}"}
        try:
            text = json.dumps(answer, default=str, allow_nan=False)
        except ValueError:
            text = json.dumps({"ok": False, "error": "The result could not be sent (a value is not a number)."})
        proto.write(text + "\n")
        proto.flush()


if __name__ == "__main__":
    main(json.loads(sys.argv[1]) if len(sys.argv) > 1 else [])
