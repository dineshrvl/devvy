"""Local mock APIs: fake endpoints served by the engine on this computer (Mock API screen).

GET    /api/studio/mock/_manage/mocks        every mock
POST   /api/studio/mock/_manage/mocks        {name, endpoints, enabled, expires_at}  make one
PUT    /api/studio/mock/_manage/mocks/{id}   the same fields                          replace it
DELETE /api/studio/mock/_manage/mocks/{id}
ANY    /api/studio/mock/{id}/{path}          the mock itself (see mockapi/core.py)

Definitions are kept in <data dir>/mocks/mocks.json, readable only by the user. A mock's id is 20
random hex characters: the engine guard (engine_guard.py) lets requests for a mock in without the
engine key, so the user's own programs, scripts and pages can call it, but only on 127.0.0.1 and
only with the id. The management routes need the key like every other engine route.

Expiry is optional here (expires_at, ISO time, at most a year ahead): an expired mock answers 410
until it is given a new expiry or deleted. A mock that is turned off answers 503.

Never served by the public server: public_guard.py lists "mock" in NEVER_PUBLIC, and these routes
refuse when DEVVY_PUBLIC=1 all the same. Shareable mocks live on the licence server instead
(licensing/mocks.py).
"""
from __future__ import annotations

import json
import os
import re
import secrets
import threading
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Dict, List, Optional

from fastapi import APIRouter, HTTPException, Request
from pydantic import Field

from mockapi import core

router = APIRouter(prefix="/mock", tags=["studio-mock"])

ID_RE = re.compile(r"^[0-9a-f]{20}$")
MAX_MOCKS = 200
_lock = threading.Lock()
_cache: Dict[str, Dict[str, dict]] = {}
_stamps: Dict[str, object] = {}  # the file's mtime, size and inode when it was read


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
        json.dump({"version": 1, "mocks": list(mocks.values())}, f)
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


class MockIn(core.MockDef):
    enabled: bool = True
    expires_at: Optional[datetime] = Field(default=None, description="When it stops answering; none for never.")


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
    return {"id": mock_id, "name": req.name, "enabled": req.enabled, "expires_at": exp,
            "created_at": created or now, "updated_at": now,
            "endpoints": [e.model_dump() for e in req.endpoints]}


def _view(m: dict) -> dict:
    return {**m, "expired": _expired(m), "path": f"/api/studio/mock/{m['id']}"}


@router.get("/_manage/mocks")
async def list_mocks():
    refuse_public()
    with _lock:
        mocks = list(_load().values())
    mocks.sort(key=lambda m: m.get("created_at", ""))
    return {"mocks": [_view(m) for m in mocks]}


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
            raise HTTPException(404, "No such mock.")
        rec = _record(req, mock_id, old.get("created_at"))
        mocks[mock_id] = rec
        _save(mocks)
    return _view(rec)


@router.delete("/_manage/mocks/{mock_id}")
async def delete_mock(mock_id: str):
    refuse_public()
    with _lock:
        mocks = _load()
        if mocks.pop(mock_id, None) is None:
            raise HTTPException(404, "No such mock.")
        _save(mocks)
    return {"ok": True}


_ALL = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]


@router.api_route("/{mock_id}", methods=_ALL, include_in_schema=False)
@router.api_route("/{mock_id}/{path:path}", methods=_ALL, include_in_schema=False)
async def serve_mock(mock_id: str, request: Request, path: str = ""):
    refuse_public()
    if not ID_RE.match(mock_id):
        return core.json_reply(404, "No such mock.")
    with _lock:
        m = _load().get(mock_id)
    if not m:
        return core.json_reply(404, "No such mock. It may have been deleted.")
    if not m.get("enabled", True):
        return core.json_reply(503, "This mock is turned off in Devvy.")
    if _expired(m):
        return core.json_reply(410, "This mock has expired. Give it a new expiry in Devvy.")
    endpoints: List[core.Endpoint] = [core.Endpoint.model_validate(e) for e in m.get("endpoints", [])]
    return await core.serve(request, endpoints, path, core.LOCAL)
