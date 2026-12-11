"""Playwright's recorder for the UI Recorder (API Studio): `npx playwright codegen` started from the app.

GET  /api/studio/exec/codegen/check        whether Node.js (npx) is on this computer
POST /api/studio/exec/codegen              {url}  open Playwright's recorder on the page; answers {id}
GET  /api/studio/exec/codegen/{id}         {state: running | done | failed, script, error, hint}
POST /api/studio/exec/codegen/{id}/stop    end the recorder (what was recorded so far is kept)

Playwright opens its own browser and inspector. The user records, closes the browser, and the script
it wrote (`--target javascript -o <file>`) is handed back to the app, which turns it into steps.

The command is a list of arguments, never a shell string: the address is checked (http or https,
no spaces or control characters) and passed as one argument. On Windows npx is a .cmd file that
cmd.exe would parse, so npm's npx-cli.js is run with node.exe directly instead.

These routes start programs, so they live under /exec: the public server never serves them
(public_guard.NEVER_PUBLIC), they refuse to run when DEVVY_PUBLIC=1 all the same, and the engine
guard requires the per-launch key like every other engine route.
"""
from __future__ import annotations

import re
import shutil
import subprocess
import tempfile
import threading
import time
import uuid
from pathlib import Path
from typing import Any, Dict, List, Optional
from urllib.parse import urlsplit

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from .exec_routes import WINDOWS, _kill_tree, child_env, refuse_public

router = APIRouter(prefix="/exec/codegen", tags=["studio-codegen"])

# A recording session is ended after this long, in case the browser was left open.
MAX_SECONDS = 2 * 60 * 60
MAX_SESSIONS = 3
MAX_SCRIPT = 2 * 1024 * 1024
NODE_HINT = "Node.js is not installed. Install Node.js 18 or later from https://nodejs.org, then try again."
BROWSERS_HINT = "Playwright's browsers are not installed. Run: npx playwright install chromium"

_UNSAFE = re.compile(r"[\s\x00-\x1f\x7f\"'`<>^|\\]")


def check_url(raw: str) -> str:
    """The address as given, if it is an http or https page. Raises 400 otherwise."""
    url = (raw or "").strip()
    if not url or len(url) > 4096:
        raise HTTPException(400, "Give the address of the page to record.")
    if _UNSAFE.search(url):
        raise HTTPException(400, "The address has spaces, quotes or other characters an address cannot have.")
    parts = urlsplit(url)
    if parts.scheme not in ("http", "https"):
        raise HTTPException(400, "Only http and https pages can be recorded.")
    if not parts.hostname:
        raise HTTPException(400, f"{url} has no host.")
    if parts.username or parts.password:
        raise HTTPException(400, "Leave the user name and password out of the address; sign in on the page instead.")
    return url


def npx_command() -> Optional[List[str]]:
    """How to start npx without a shell in between, or None when Node.js is not installed."""
    if WINDOWS:
        node = shutil.which("node")
        if not node:
            return None
        cli = Path(node).parent / "node_modules" / "npm" / "bin" / "npx-cli.js"
        return [node, str(cli)] if cli.is_file() else None
    npx = shutil.which("npx")
    return [npx] if npx else None


def codegen_argv(npx: List[str], url: str, out: str) -> List[str]:
    return npx + ["--yes", "playwright", "codegen", "--target", "javascript", "-o", out, url]


def hint_for(stderr: str) -> str:
    s = stderr or ""
    if re.search(r"Executable doesn't exist|playwright install|browserType\.launch", s):
        return BROWSERS_HINT
    if re.search(r"ENOTFOUND|EAI_AGAIN|ETIMEDOUT|network", s, re.I) and "registry" in s.lower():
        return "npx could not download Playwright. Check the internet connection, or run: npm install -g playwright"
    return ""


class _Session:
    def __init__(self, proc: subprocess.Popen, tmp: tempfile.TemporaryDirectory, out: Path):
        self.proc = proc
        self.tmp = tmp
        self.out = out
        self.started = time.monotonic()
        self.stderr = bytearray()
        self.result: Optional[Dict[str, Any]] = None
        self.lock = threading.Lock()


_sessions: Dict[str, _Session] = {}
_lock = threading.Lock()


def _read_stderr(s: _Session) -> None:
    try:
        for chunk in iter(lambda: s.proc.stderr.read(4096), b""):
            if len(s.stderr) < 64 * 1024:
                s.stderr += chunk
    except (OSError, ValueError):
        pass


def _finish(s: _Session) -> Dict[str, Any]:
    """Collect the result once the process has ended (idempotent)."""
    with s.lock:
        if s.result is not None:
            return s.result
        script = ""
        try:
            if s.out.is_file():
                script = s.out.read_bytes()[:MAX_SCRIPT].decode("utf-8", "replace")
        except OSError:
            pass
        err = s.stderr.decode("utf-8", "replace").strip()
        code = s.proc.returncode
        if script.strip():
            s.result = {"state": "done", "script": script, "error": "", "hint": "", "exitCode": code}
        else:
            hint = hint_for(err)
            msg = err[-2000:] if err else ("Playwright closed without writing a script." if code == 0 else f"Playwright stopped (exit code {code}).")
            s.result = {"state": "failed", "script": "", "error": msg, "hint": hint, "exitCode": code}
        s.tmp.cleanup()
        return s.result


def _status(s: _Session) -> Dict[str, Any]:
    if s.proc.poll() is None:
        if time.monotonic() - s.started > MAX_SECONDS:
            _kill_tree(s.proc)
            s.proc.wait(timeout=10)
        else:
            return {"state": "running", "script": "", "error": "", "hint": ""}
    return _finish(s)


def _get(sid: str) -> _Session:
    with _lock:
        s = _sessions.get(sid)
    if not s:
        raise HTTPException(404, "No such recording.")
    return s


@router.get("/check")
async def codegen_check():
    refuse_public()
    cmd = npx_command()
    return {"node": bool(cmd), "hint": "" if cmd else NODE_HINT}


class CodegenStart(BaseModel):
    url: str = ""


@router.post("")
async def codegen_start(req: CodegenStart):
    refuse_public()
    url = check_url(req.url)
    npx = npx_command()
    if not npx:
        raise HTTPException(400, NODE_HINT)
    with _lock:
        for sid in [k for k, v in _sessions.items() if v.result is not None]:
            _sessions.pop(sid, None)
        if sum(1 for v in _sessions.values() if v.proc.poll() is None) >= MAX_SESSIONS:
            raise HTTPException(409, "Playwright's recorder is already open. Close its browser window first.")
    tmp = tempfile.TemporaryDirectory(prefix="devvy-codegen-")
    out = Path(tmp.name) / "recording.js"
    kw: Dict[str, Any] = {}
    if WINDOWS:
        kw["creationflags"] = getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0) | getattr(subprocess, "CREATE_NO_WINDOW", 0)
    else:
        kw["start_new_session"] = True
    try:
        proc = subprocess.Popen(codegen_argv(npx, url, str(out)), stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                                stderr=subprocess.PIPE, cwd=tmp.name, env=child_env(), **kw)
    except OSError as e:
        tmp.cleanup()
        raise HTTPException(400, f"Could not start Playwright: {e}. {NODE_HINT}")
    s = _Session(proc, tmp, out)
    threading.Thread(target=_read_stderr, args=(s,), daemon=True).start()
    sid = uuid.uuid4().hex
    with _lock:
        _sessions[sid] = s
    return {"id": sid}


@router.get("/{sid}")
async def codegen_status(sid: str):
    refuse_public()
    return _status(_get(sid))


@router.post("/{sid}/stop")
async def codegen_stop(sid: str):
    refuse_public()
    s = _get(sid)
    if s.proc.poll() is None:
        _kill_tree(s.proc)
        try:
            s.proc.wait(timeout=10)
        except subprocess.TimeoutExpired:
            pass
    return _finish(s)


def _reset_for_tests() -> None:
    with _lock:
        for s in _sessions.values():
            if s.proc.poll() is None:
                _kill_tree(s.proc)
        _sessions.clear()

