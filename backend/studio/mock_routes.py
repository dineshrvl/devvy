"""Local mock APIs: fake APIs served by the engine on this computer (Mock API screen).

GET    /api/studio/mock/_manage/mocks             every mock
POST   /api/studio/mock/_manage/mocks             {name, routes, env, settings, enabled, expires_at, folder}  make one
PUT    /api/studio/mock/_manage/mocks/{id}        the same fields                                           replace it
DELETE /api/studio/mock/_manage/mocks/{id}
GET    /api/studio/mock/_manage/mocks/{id}/logs   ?after=<seq>: the requests it answered since then
DELETE /api/studio/mock/_manage/mocks/{id}/logs   clear them
ANY    /api/studio/mock/{id}/{path}               the mock itself (see mockapi/core.py)

Definitions (mockapi/core.py, version 2: routes with several responses and rules, variables and
settings) are kept in <data dir>/mocks/mocks.json, readable only by the user. Version 1 records
(a list of endpoints) are read as routes, and still accepted by POST and PUT, so an older app can
keep using them; every record is listed with `endpoints` too (its routes' default responses) for
such an app.

A mock's id is 20 random hex characters: the engine guard (engine_guard.py) lets requests for a mock
in without the engine key, so the user's own programs, scripts and pages can call it, but only on
127.0.0.1 and only with the id. The management routes need the key like every other engine route.
CORS for a mock is its own setting (on by default): server.py leaves mock paths out of the engine's
CORS rules and this module answers preflights and adds the headers when the mock has CORS on.

The request log is kept in memory only, the last LOG_SIZE requests per mock: time, method, path,
status, duration, and which route and response answered and why. Bodies and headers are not kept.

Expiry is optional here (expires_at, ISO time, at most a year ahead): an expired mock answers 410
until it is given a new expiry or deleted. A mock that is turned off answers 503.

Never served by the public server: public_guard.py lists "mock" in NEVER_PUBLIC, and these routes
refuse when DEVVY_PUBLIC=1 all the same. Shareable mocks live on the licence server instead
(licensing/mocks.py).
"""
from __future__ import annotations

import itertools
import json
import os
import re
import secrets
import threading
import time
from collections import deque
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Deque, Dict, Optional, Tuple

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import Response
from pydantic import Field, ValidationError

from mockapi import core

router = APIRouter(prefix="/mock", tags=["studio-mock"])

ID_RE = re.compile(r"^[0-9a-f]{20}$")
FOLDER_RE = re.compile(r"^[A-Za-z0-9_-]{1,40}$")
MAX_MOCKS = 200
LOG_SIZE = 300
_lock = threading.Lock()
_cache: Dict[str, Dict[str, dict]] = {}
_stamps: Dict[str, object] = {}  # the file's mtime, size and inode when it was read
_defs: Dict[str, Tuple[str, core.MockDef]] = {}  # id -> (updated_at, checked definition)
_logs: Dict[str, Deque[dict]] = {}
_seq = itertools.count(1)


def refuse_public() -> None:
    if os.environ.get("DEVVY_PUBLIC") == "1":
        raise HTTPException(404, "Not found")


def _file() -> Path:
    from connectors.paths import data_dir  # same place as the rest of the engine's data
    d = data_dir() / "mocks"
    d.mkdir(parents=True, exist_ok=True)
    try:
        os.chmod(d, 0o700)
    except OSError:
        pass
    return d / "mocks.json"


def _stamp(path: Path):
    try:
        st = path.stat()
        return (st.st_mtime_ns, st.st_size, st.st_ino)
    except OSError:
        return None


def _load() -> Dict[str, dict]:
    """The mocks on disk. Read again whenever the file changed: the desktop app and the VS Code
    extension can each run an engine on the same data folder, and a mock one of them deleted must
    stop answering in the other (and must not be written back by it)."""
    path = _file()
    key = str(path)
    stamp = _stamp(path)
    cached = _cache.get(key)
    if cached is None or _stamps.get(key) != stamp:
        try:
            data = json.loads(path.read_text("utf-8"))
            _cache[key] = {m["id"]: m for m in data.get("mocks", []) if isinstance(m, dict) and ID_RE.match(str(m.get("id", "")))}
        except (OSError, ValueError, KeyError, AttributeError):
            _cache[key] = {}
        _stamps[key] = stamp
    return _cache[key]


def _save(mocks: Dict[str, dict]) -> None:
    path = _file()
    tmp = path.with_name(path.name + ".tmp")
    fd = os.open(str(tmp), os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        json.dump({"version": core.VERSION, "mocks": list(mocks.values())}, f)
    os.replace(tmp, path)
    _stamps[str(path)] = _stamp(path)


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _iso(d: datetime) -> str:
    return d.astimezone(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def _expired(m: dict) -> bool:
    exp = m.get("expires_at")
    if not exp:
        return False
    try:
        return datetime.fromisoformat(exp.replace("Z", "+00:00")) <= _now()
    except ValueError:
        return False


def _def(m: dict) -> core.MockDef:
    """The record's definition, checked (version 1 records read as routes). Kept until it changes."""
    hit = _defs.get(m["id"])
    stamp = f"{m.get('updated_at', '')}|{id(m)}"
    if hit and hit[0] == stamp:
        return hit[1]
    stored = m.get("endpoints") if "routes" not in m else {"routes": m.get("routes"), "env": m.get("env"), "settings": m.get("settings")}
    d = core.load_def(m.get("name", "Mock API"), stored or [])
    _defs[m["id"]] = (stamp, d)
    return d


class MockIn(core.MockDef):
    enabled: bool = True
    expires_at: Optional[datetime] = Field(default=None, description="When it stops answering; none for never.")
    folder: Optional[str] = Field(default=None, max_length=40, description="The screen's folder for it.")


def _record(req: MockIn, mock_id: str, created: Optional[str] = None) -> dict:
    try:
        core.check_limits(req, core.LOCAL)
    except ValueError as e:
        raise HTTPException(422, str(e))
    exp = None
    if req.expires_at is not None:
        at = req.expires_at if req.expires_at.tzinfo else req.expires_at.replace(tzinfo=timezone.utc)
        if at > _now() + timedelta(days=366):
            raise HTTPException(422, "The expiry can be at most a year ahead.")
        exp = _iso(at)
    now = _iso(_now())
    folder = req.folder if req.folder and FOLDER_RE.match(req.folder) else None
    stored = req.stored()
    return {"id": mock_id, "name": req.name, "enabled": req.enabled, "expires_at": exp, "folder": folder,
            "created_at": created or now, "updated_at": now, "version": core.VERSION,
            "routes": stored["routes"], "env": stored["env"], "settings": stored["settings"]}


def _view(m: dict) -> dict:
    d = _def(m)
    stored = d.stored()
    return {"id": m["id"], "name": m.get("name", "Mock API"), "enabled": m.get("enabled", True), "expires_at": m.get("expires_at"),
            "folder": m.get("folder"), "created_at": m.get("created_at", ""), "updated_at": m.get("updated_at", ""),
            "version": core.VERSION, "routes": stored["routes"], "env": stored["env"], "settings": stored["settings"],
            "endpoints": core.legacy_endpoints(d.routes), "expired": _expired(m), "path": f"/api/studio/mock/{m['id']}"}


@router.get("/_manage/mocks")
async def list_mocks():
    refuse_public()
    with _lock:
        mocks = list(_load().values())
        mocks.sort(key=lambda m: m.get("created_at", ""))
        out = []
        for m in mocks:
            try:
                out.append(_view(m))
            except (ValidationError, ValueError):
                continue  # a record this version cannot read: left in the file, not listed
    return {"mocks": out}


@router.post("/_manage/mocks")
async def create_mock(req: MockIn):
    refuse_public()
    with _lock:
        mocks = _load()
        if len(mocks) >= MAX_MOCKS:
            raise HTTPException(422, f"You can keep at most {MAX_MOCKS} mocks. Delete one first.")
        rec = _record(req, secrets.token_hex(10))
        mocks[rec["id"]] = rec
        _save(mocks)
        return _view(rec)


@router.put("/_manage/mocks/{mock_id}")
async def update_mock(mock_id: str, req: MockIn):
    refuse_public()
    with _lock:
        mocks = _load()
        old = mocks.get(mock_id)
        if not old:
            raise HTTPException(404, "No such mock. It may have been deleted.")
        rec = _record(req, mock_id, old.get("created_at"))
        mocks[mock_id] = rec
        _save(mocks)
        core.reset_turns(mock_id)
        return _view(rec)


@router.delete("/_manage/mocks/{mock_id}")
async def delete_mock(mock_id: str):
    refuse_public()
    with _lock:
        mocks = _load()
        if mocks.pop(mock_id, None) is None:
            raise HTTPException(404, "No such mock. It may have been deleted already.")
        _save(mocks)
        _defs.pop(mock_id, None)
        _logs.pop(mock_id, None)
        core.reset_turns(mock_id)
    return {"ok": True}


@router.get("/_manage/mocks/{mock_id}/logs")
async def get_logs(mock_id: str, after: int = 0):
    refuse_public()
    with _lock:
        if mock_id not in _load():
            raise HTTPException(404, "No such mock. It may have been deleted.")
        entries = [e for e in _logs.get(mock_id, ()) if e["seq"] > after]
    return {"entries": entries, "last": entries[-1]["seq"] if entries else after, "size": LOG_SIZE}


@router.delete("/_manage/mocks/{mock_id}/logs")
async def clear_logs(mock_id: str):
    refuse_public()
    with _lock:
        _logs.pop(mock_id, None)
    return {"ok": True}


def _log(mock_id: str, request: Request, path: str, started: float, out: core.Outcome) -> None:
    q = request.url.query
    shown = ("/" + path.lstrip("/") + (f"?{q}" if q else ""))[:500]
    entry = {"seq": next(_seq), "at": _iso(_now()), "method": request.method, "path": shown,
             "ms": round((time.monotonic() - started) * 1000), **out.as_dict()}
    with _lock:
        if mock_id in _load():
            _logs.setdefault(mock_id, deque(maxlen=LOG_SIZE)).append(entry)


_ALL = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]


def _cors(request: Request, r: Response, on: bool = True) -> Response:
    if on and "origin" in request.headers:
        for k, v in core.cors_headers(request).items():
            r.headers[k] = v
    return r


@router.api_route("/{mock_id}", methods=_ALL, include_in_schema=False)
@router.api_route("/{mock_id}/{path:path}", methods=_ALL, include_in_schema=False)
async def serve_mock(mock_id: str, request: Request, path: str = ""):
    refuse_public()
    started = time.monotonic()
    if not ID_RE.match(mock_id):
        return _cors(request, core.json_reply(404, "No such mock."))
    with _lock:
        m = _load().get(mock_id)
        try:
            d = _def(m) if m else None
        except (ValidationError, ValueError):
            d = None
    if not m or d is None:
        return _cors(request, core.json_reply(404, "No such mock. It may have been deleted."))
    if core.is_preflight(request) and d.settings.cors:
        return Response(status_code=204, headers=core.cors_headers(request))
    if not m.get("enabled", True):
        out = core.Outcome(503, "The mock is turned off.")
        _log(mock_id, request, path, started, out)
        return _cors(request, core.json_reply(503, "This mock is turned off in Devvy."))
    if _expired(m):
        out = core.Outcome(410, "The mock has expired.")
        _log(mock_id, request, path, started, out)
        return _cors(request, core.json_reply(410, "This mock has expired. Give it a new expiry in Devvy."))
    r, out = await core.respond(request, d, path, core.LOCAL, state_key=mock_id)
    _log(mock_id, request, path, started, out)
    return _cors(request, r, d.settings.cors)
