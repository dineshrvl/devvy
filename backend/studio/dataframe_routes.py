"""DataFrame Studio and SQL on Files on the engine (/api/studio/dataframe).

    POST   /api/studio/dataframe/upload   multipart: session, file     keep a file for the session; answers {name, path, size}
    POST   /api/studio/dataframe/run      {session, code, needs, timeout, maxRows, maxChars}  run a pandas cell
    POST   /api/studio/dataframe/sql      {session, query, tables, timeout, maxRows}           DuckDB SQL on the session's files
    POST   /api/studio/dataframe/export   {session, name, format}       a DataFrame as a CSV, JSON, JSON Lines, Parquet or Excel file
    POST   /api/studio/dataframe/cancel   {session}                     stop what runs (the session's variables are lost)
    DELETE /api/studio/dataframe/{session}                               stop the session and delete its files

Each screen has a session: a separate Python process (studio/dataframe_kernel.py) started with the
engine's own interpreter, so a cell's variables stay for the next cell and a crash or a runaway loop
never touches the engine. The process gets the engine's environment without its credentials
(exec_routes.child_env) and works in a private temporary folder holding the uploaded files.

pandas, numpy, pyarrow and DuckDB are add-ons (addons.py): the engine downloads them the first time,
after the user agrees in the app. A request that needs one that is not installed answers 424 with
{"detail": {"message", "addon"}}, and the app offers the download, then asks again.

Limits: a cell may run for `timeout` seconds (default 120, at most 600); after that the process is
stopped and the session starts afresh on the next request. A result table carries at most maxRows
rows (default 1,000, at most 10,000) with the total count; stdout, stderr and text results are cut at
200,000 characters. At most MAX_SESSIONS processes run at once; the least recently used one is
stopped first, and an idle one is stopped after IDLE_S seconds.

Engine only, like db_routes.py: never on the public server (public_guard.NEVER_PUBLIC lists
"dataframe", and refuse_public() refuses it as well), not on a remote runner, not for a website paired
with the engine (a website could otherwise run code on this computer).
"""
from __future__ import annotations

import json
import os
import queue
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

import addons

from .exec_routes import _kill_tree, child_env, refuse_public

router = APIRouter(prefix="/dataframe", tags=["studio-dataframe"])

KERNEL = Path(__file__).with_name("dataframe_kernel.py")
DEFAULT_TIMEOUT = 120.0
MAX_TIMEOUT = 600.0
START_TIMEOUT = 60.0
MAX_SESSIONS = 4
IDLE_S = 30 * 60
MAX_UPLOAD = 4 * 1024 ** 3
# Add-ons a request may ask for.
NEEDS = ("pandas", "pyarrow", "duckdb")
FORMATS = {"csv": ("text/csv", ".csv"), "json": ("application/json", ".json"), "jsonl": ("application/x-ndjson", ".jsonl"),
           "parquet": ("application/vnd.apache.parquet", ".parquet"),
           "xlsx": ("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ".xlsx")}
_SID = re.compile(r"^[A-Za-z0-9_-]{6,64}$")


def guard(request: Request) -> None:
    refuse_public()
    if os.environ.get("DEVVY_ENGINE_REMOTE") == "1":
        raise HTTPException(404, "Not found")
    if request.scope.get("devvy_auth") == "pair":
        raise HTTPException(403, "DataFrame Studio runs Python on this computer, so it works in the Devvy desktop app "
                                 "and the VS Code extension, not from a website. The web app runs it in the browser instead.")


def kernel_command() -> List[str]:
    """The engine's own Python: add-ons are built for it (cp313), not for whatever python3 is on PATH."""
    if getattr(sys, "frozen", False):
        return [sys.executable, "--run-python", str(KERNEL)]
    return [sys.executable, str(KERNEL)]


def _chain(name: str, out: List[str]) -> List[str]:
    for req in addons.ADDONS[name].get("requires", []):
        _chain(req, out)
    if name not in out:
        out.append(name)
    return out


def addon_paths(needs: List[str]) -> List[str]:
    """The folders of the add-ons these needs come down to. 424 for the first one not installed."""
    paths: List[str] = []
    for n in needs:
        if n not in NEEDS:
            raise HTTPException(400, f"Unknown add-on: {n}")
        for name in _chain(n, []):
            try:
                if addons.bundled(name):
                    continue
            except Exception:
                pass
            if not addons.installed(name):
                why = addons.unavailable_reason(n)
                if why:
                    raise HTTPException(424, {"message": why, "addon": n, "unavailable": True})
                raise HTTPException(424, {"message": str(addons.AddonMissing(n)), "addon": n})
            p = str(addons.target(name))
            if p not in paths:
                paths.append(p)
    return paths


class KernelGone(Exception):
    """The process ended (timeout, cancel or a crash)."""


class Session:
    def __init__(self, sid: str):
        self.sid = sid
        self.dir = Path(tempfile.mkdtemp(prefix="devvy-df-"))
        self.proc: Optional[subprocess.Popen] = None
        self.lines: "queue.Queue[Optional[str]]" = queue.Queue()
        self.paths: List[str] = []
        self.lock = threading.Lock()
        self.used = time.monotonic()
        self.stderr = bytearray()

    # ------------------------------------------------------------ process
    def _read(self, proc: subprocess.Popen, q: "queue.Queue[Optional[str]]") -> None:
        try:
            for line in iter(proc.stdout.readline, b""):
                q.put(line.decode("utf-8", "replace"))
        except (OSError, ValueError):
            pass
        q.put(None)

    def _drain_err(self, proc: subprocess.Popen) -> None:
        try:
            for chunk in iter(lambda: proc.stderr.read(4096), b""):
                self.stderr = (self.stderr + chunk)[-20000:]
        except (OSError, ValueError):
            pass

    def alive(self) -> bool:
        return self.proc is not None and self.proc.poll() is None

    def start(self) -> None:
        kw: Dict[str, Any] = {}
        if os.name == "nt":
            kw["creationflags"] = getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0) | getattr(subprocess, "CREATE_NO_WINDOW", 0)
        else:
            kw["start_new_session"] = True
        self.lines = queue.Queue()
        self.paths = []
        self.stderr = bytearray()
        env = child_env({"DEVVY_DF_DIR": str(self.dir), "MPLBACKEND": "Agg"})
        self.proc = subprocess.Popen(kernel_command() + ["[]"], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                     stderr=subprocess.PIPE, cwd=str(self.dir), env=env, **kw)
        threading.Thread(target=self._read, args=(self.proc, self.lines), daemon=True).start()
        threading.Thread(target=self._drain_err, args=(self.proc,), daemon=True).start()
        first = self._next(START_TIMEOUT)
        if not first.get("ready"):
            self.stop()
            raise HTTPException(500, "The Python process for DataFrame Studio did not start.")

    def stop(self) -> None:
        p, self.proc = self.proc, None
        if p is not None:
            _kill_tree(p)
            try:
                p.wait(timeout=5)
            except Exception:
                pass
            for pipe in (p.stdin, p.stdout, p.stderr):
                try:
                    pipe and pipe.close()
                except OSError:
                    pass

    def _next(self, timeout: float) -> Dict[str, Any]:
        try:
            line = self.lines.get(timeout=timeout)
        except queue.Empty:
            raise TimeoutError()
        if line is None:
            raise KernelGone(self.stderr.decode("utf-8", "replace")[-2000:])
        return json.loads(line)

    def call(self, req: Dict[str, Any], timeout: float, paths: List[str]) -> Dict[str, Any]:
        """Send a request and wait for its answer; the process is stopped when the time runs out."""
        self.used = time.monotonic()
        if not self.alive():
            self.start()
        new = [p for p in paths if p not in self.paths]
        if new:
            self._send({"op": "path", "paths": new}, START_TIMEOUT)
            self.paths += new
        return self._send(req, timeout)

    def _send(self, req: Dict[str, Any], timeout: float) -> Dict[str, Any]:
        p = self.proc
        try:
            p.stdin.write((json.dumps(req) + "\n").encode("utf-8"))
            p.stdin.flush()
        except (OSError, ValueError, AttributeError):
            raise KernelGone(self.stderr.decode("utf-8", "replace")[-2000:])
        try:
            return self._next(timeout)
        except TimeoutError:
            self.stop()
            raise

    def close(self) -> None:
        self.stop()
        shutil.rmtree(self.dir, ignore_errors=True)


_sessions: Dict[str, Session] = {}
_lock = threading.Lock()


def _session(sid: str, create: bool = True) -> Session:
    if not _SID.match(sid or ""):
        raise HTTPException(400, "Bad session id.")
    with _lock:
        now = time.monotonic()
        for k, s in list(_sessions.items()):  # idle ones
            if k != sid and now - s.used > IDLE_S and not s.lock.locked():
                s.close()
                _sessions.pop(k, None)
        s = _sessions.get(sid)
        if s is None:
            if not create:
                raise HTTPException(404, "This session has ended. Run the cells again.")
            running = sorted((x for x in _sessions.values() if x.alive()), key=lambda x: x.used)
            for old in running[: max(0, len(running) - MAX_SESSIONS + 1)]:
                if not old.lock.locked():
                    old.stop()
            s = _sessions[sid] = Session(sid)
        return s


def clamp(t: Optional[float]) -> float:
    try:
        v = float(t) if t is not None else DEFAULT_TIMEOUT
    except (TypeError, ValueError):
        v = DEFAULT_TIMEOUT
    return DEFAULT_TIMEOUT if v <= 0 else min(v, MAX_TIMEOUT)


def _run(s: Session, req: Dict[str, Any], timeout: float, paths: List[str]) -> Dict[str, Any]:
    if not s.lock.acquire(timeout=1):
        raise HTTPException(409, "Something is still running in this screen. Wait for it or press Stop.")
    t0 = time.monotonic()
    try:
        answer = s.call(req, timeout, paths)
        answer["durationMs"] = int((time.monotonic() - t0) * 1000)
        return answer
    except TimeoutError:
        return {"ok": False, "timedOut": True, "restarted": True, "durationMs": int((time.monotonic() - t0) * 1000),
                "error": f"Stopped after {timeout:g} seconds (the time limit). The Python session was restarted, so "
                         "variables are gone: run the cells again, or raise the time limit.", "result": {"kind": "none"}}
    except KernelGone as e:
        s.stop()
        detail = str(e).strip()
        return {"ok": False, "restarted": True, "durationMs": int((time.monotonic() - t0) * 1000), "result": {"kind": "none"},
                "error": "The Python session stopped (it was cancelled, ran out of memory or crashed) and was restarted, "
                         "so variables are gone." + (f"\n\n{detail}" if detail else "")}
    finally:
        s.lock.release()


# ------------------------------------------------------------------------------------------ routes

class RunBody(BaseModel):
    session: str
    code: str = ""
    needs: List[str] = Field(default_factory=lambda: ["pandas"])
    timeout: Optional[float] = DEFAULT_TIMEOUT
    maxRows: int = 1000
    maxChars: int = 200_000


class SqlBody(BaseModel):
    session: str
    query: str
    tables: Dict[str, str] = Field(default_factory=dict)
    timeout: Optional[float] = DEFAULT_TIMEOUT
    maxRows: int = 1000


class ExportBody(BaseModel):
    session: str
    name: str = "df"
    format: str = "csv"


class SessionBody(BaseModel):
    session: str


def safe_name(name: str) -> str:
    base = Path(name.replace("\\", "/")).name
    base = re.sub(r"[^\w.\- ]+", "_", base).strip(" .") or "file"
    return base[:120]


@router.post("/upload")
async def upload(request: Request, session: str = Form(...), file: UploadFile = File(...)):
    guard(request)
    s = _session(session)
    name = safe_name(file.filename or "file")
    dest = s.dir / name
    size = 0
    with open(dest, "wb") as f:
        while True:
            chunk = await file.read(1 << 20)
            if not chunk:
                break
            size += len(chunk)
            if size > MAX_UPLOAD:
                f.close()
                dest.unlink(missing_ok=True)
                raise HTTPException(413, "Files larger than 4 GB are not taken.")
            f.write(chunk)
    s.used = time.monotonic()
    return {"name": name, "path": str(dest), "size": size}


@router.post("/run")
async def run(request: Request, body: RunBody):
    guard(request)
    paths = addon_paths(body.needs)
    s = _session(body.session)
    req = {"op": "run", "code": body.code, "maxRows": body.maxRows, "maxChars": body.maxChars}
    return await run_in_threadpool(_run, s, req, clamp(body.timeout), paths)


@router.post("/sql")
async def sql(request: Request, body: SqlBody):
    guard(request)
    paths = addon_paths(["duckdb"])
    s = _session(body.session)
    tables: Dict[str, str] = {}
    for view, fname in body.tables.items():
        if not re.match(r"^[A-Za-z_][A-Za-z0-9_]{0,62}$", view):
            raise HTTPException(400, f"Bad table name: {view}")
        p = s.dir / safe_name(fname)
        if not p.is_file():
            raise HTTPException(404, f"{fname} is not loaded in this screen any more. Add it again.")
        tables[view] = str(p)
    req = {"op": "sql", "query": body.query, "tables": tables, "maxRows": body.maxRows}
    return await run_in_threadpool(_run, s, req, clamp(body.timeout), paths)


@router.post("/export")
async def export(request: Request, body: ExportBody):
    guard(request)
    if body.format not in FORMATS:
        raise HTTPException(400, f"Unknown format: {body.format}")
    if not re.match(r"^[A-Za-z_][A-Za-z0-9_]*$", body.name):
        raise HTTPException(400, "Give the name of a DataFrame variable, such as df.")
    paths = addon_paths(["pyarrow"] if body.format == "parquet" else ["pandas"])
    s = _session(body.session, create=False)
    mime, ext = FORMATS[body.format]
    out = s.dir / f".export-{body.name}{ext}"
    answer = await run_in_threadpool(_run, s, {"op": "export", "name": body.name, "format": body.format, "path": str(out)},
                                     MAX_TIMEOUT, paths)
    if not answer.get("ok"):
        raise HTTPException(400, answer.get("error") or "The export failed.")
    try:
        data = out.read_bytes()
    finally:
        out.unlink(missing_ok=True)
    return Response(data, media_type=mime, headers={"Content-Disposition": f'attachment; filename="{body.name}{ext}"'})


@router.post("/cancel")
async def cancel(request: Request, body: SessionBody):
    guard(request)
    with _lock:
        s = _sessions.get(body.session)
    if s is None or not s.alive():
        return {"ok": False}
    s.stop()  # the waiting request sees the process end and answers "restarted"
    return {"ok": True}


@router.delete("/{session}")
async def close(request: Request, session: str):
    guard(request)
    with _lock:
        s = _sessions.pop(session, None)
    if s is not None:
        await run_in_threadpool(s.close)
    return {"ok": True}


def close_all() -> None:
    """Stop every session (the engine is stopping)."""
    with _lock:
        items = list(_sessions.values())
        _sessions.clear()
    for s in items:
        s.close()
