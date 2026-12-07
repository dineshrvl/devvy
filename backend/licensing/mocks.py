"""Shareable mock APIs, served by the licence server at https://api.thedevvy.com/mock/<id>/<path>.

Free, with no account: whoever creates a mock gets a manage token, shown once, and needs it to
read, change or delete the mock. Only a SHA-256 hash of the token is stored.

POST   /api/licensing/mocks          {name, endpoints, expires_in_minutes}  -> {id, url, token, expires_at, ...}
GET    /api/licensing/mocks/{id}     Authorization: Bearer <token>          -> the definition
PUT    /api/licensing/mocks/{id}     the same body as POST (expires_in_minutes optional: keeps the expiry)
DELETE /api/licensing/mocks/{id}
ANY    /mock/{id}/{path}             the mock itself (definitions, matching and templates: mockapi/core.py)

Every mock expires: 10 minutes to 30 days after it is created or last given a new expiry, 7 days by
default. Expired mocks answer 404 and are deleted when someone calls them and by a sweep that runs
at most once a minute when mocks are created or called.

Limits (mockapi.core.HOSTED): 20 endpoints, 64 KB per response body, 256 KB per mock, 3 s delay.
Per address: 10 new mocks an hour, 25 live mocks, 120 changes an hour, 300 calls a minute. Per
mock: 120 calls a minute. At most MAX_LIVE mocks in all. The counters are in memory, which is right
for the single worker this server runs with (deploy/staging/compose.yml).

CORS: any web page may call these routes (no cookies are used; the token is a header), so they
answer CORS themselves, preflights included. app.py keeps its website-only CORS for every other
route (see open_cors).

Safety: responses are JSON, plain text, XML or CSV only, with `Content-Security-Policy: sandbox`
and `X-Content-Type-Options: nosniff`, and hosted mocks cannot set cookies, redirect (Location,
Refresh) or ask for a download, so a mock address cannot serve a phishing page.
"""
from __future__ import annotations

import hashlib
import hmac
import json
import os
import re
import secrets
import time
from contextlib import contextmanager
from collections import defaultdict, deque
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse, Response
from pydantic import Field, ValidationError

from mockapi import core

from . import server

router = server.router                # /api/licensing/mocks...
serve_router = APIRouter()             # /mock/... (app.py mounts it at the root)

ID_RE = re.compile(r"^[0-9a-f]{16}$")
DEFAULT_MINUTES = 7 * 24 * 60
MIN_MINUTES = 10
MAX_MINUTES = 30 * 24 * 60
MAX_LIVE = int(os.environ.get("DEVVY_MOCK_MAX_LIVE", "20000"))
CREATES_PER_HOUR = 10
LIVE_PER_ADDRESS = 25
CHANGES_PER_HOUR = 120
CALLS_PER_MINUTE_ADDRESS = 300
CALLS_PER_MINUTE_MOCK = 120
MAX_REQUEST = 400 * 1024       # bytes of a create or update request
SWEEP_EVERY = 60.0

_SCHEMA = """
    CREATE TABLE IF NOT EXISTS mocks (
        id TEXT PRIMARY KEY, token_hash TEXT NOT NULL, name TEXT NOT NULL, endpoints TEXT NOT NULL,
        created_at REAL NOT NULL, updated_at REAL NOT NULL, expires_at REAL NOT NULL, owner TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS idx_mocks_expires ON mocks(expires_at);
    CREATE INDEX IF NOT EXISTS idx_mocks_owner ON mocks(owner);
"""
_last_sweep = 0.0
_hits: dict = defaultdict(deque)


class MockReq(core.MockDef):
    expires_in_minutes: Optional[int] = Field(default=None, ge=MIN_MINUTES, le=MAX_MINUTES)


# ---- helpers ----

def open_cors(path: str) -> bool:
    """Paths that answer CORS themselves, for any origin (app.py skips its own CORS rules for them)."""
    return path == "/mock" or path.startswith("/mock/") or path == "/api/licensing/mocks" or path.startswith("/api/licensing/mocks/")


def _cors(request: Request) -> dict:
    asked = request.headers.get("access-control-request-headers", "")
    allow = ", ".join(h.strip() for h in asked.split(",") if re.fullmatch(r"[A-Za-z0-9-]{1,64}", h.strip()))[:1000]
    return {
        "access-control-allow-origin": "*",
        "access-control-allow-methods": "GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS",
        "access-control-allow-headers": allow or "Content-Type, Authorization",
        "access-control-expose-headers": "*",
        "access-control-max-age": "600",
    }


def _preflight(request: Request) -> bool:
    return request.method == "OPTIONS" and "access-control-request-method" in request.headers


def _json(request: Request, data, status: int = 200, extra: Optional[dict] = None) -> JSONResponse:
    return JSONResponse(data, status_code=status, headers={**_cors(request), "cache-control": "no-store", **(extra or {})})


def _err(request: Request, status: int, detail: str, extra: Optional[dict] = None) -> JSONResponse:
    return _json(request, {"detail": detail}, status, extra)


def _with_cors(request: Request, r: Response) -> Response:
    for k, v in _cors(request).items():
        r.headers[k] = v
    return r


def client_address(request: Request) -> str:
    """The caller's address. Behind our proxies the last public X-Forwarded-For entry is theirs."""
    import ipaddress
    for part in reversed([p.strip() for p in request.headers.get("x-forwarded-for", "").split(",") if p.strip()]):
        try:
            ip = ipaddress.ip_address(part)
        except ValueError:
            continue
        if not (ip.is_private or ip.is_loopback or ip.is_link_local):
            return part
    return request.client.host if request.client else "unknown"


def _owner(request: Request) -> str:
    return hashlib.sha256(("devvy-mock:" + client_address(request)).encode()).hexdigest()[:32]


def _limited(bucket: str, limit: int, window: float) -> Optional[int]:
    """Seconds to wait when `bucket` has used up `limit` in `window`, else None (and this one counts)."""
    now = time.monotonic()
    q = _hits[bucket]
    while q and now - q[0] >= window:
        q.popleft()
    if len(q) >= limit:
        return int(window - (now - q[0])) + 1
    q.append(now)
    if len(_hits) > 100_000:
        for k in [k for k, v in _hits.items() if not v or now - v[-1] >= 3600]:
            del _hits[k]
    return None


def _hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def _iso(t: float) -> str:
    return datetime.fromtimestamp(t, timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def _base(request: Request) -> str:
    env = os.environ.get("DEVVY_MOCK_PUBLIC_URL", "").rstrip("/")
    if env:
        return env
    proto = request.headers.get("x-forwarded-proto", request.url.scheme).split(",")[0].strip() or "https"
    host = request.headers.get("host", "api.thedevvy.com")
    return f"{proto}://{host}"


def _sweep(con, force: bool = False) -> int:
    global _last_sweep
    now = time.time()
    if not force and now - _last_sweep < SWEEP_EVERY:
        return 0
    _last_sweep = now
    return con.execute("DELETE FROM mocks WHERE expires_at <= ?", (now,)).rowcount


@contextmanager
def _con():
    """The licence server's database, with the mocks table in it."""
    with server._db() as con:
        con.executescript(_SCHEMA)
        yield con


async def _read(request: Request):
    """The JSON body as a MockReq, or an error response."""
    try:
        length = int(request.headers.get("content-length", "0"))
    except ValueError:
        length = 0
    if length > MAX_REQUEST:
        return None, _err(request, 413, f"The mock is too large (limit {core.HOSTED.max_total // 1024} KB).")
    raw = b""
    async for chunk in request.stream():
        raw += chunk
        if len(raw) > MAX_REQUEST:
            return None, _err(request, 413, f"The mock is too large (limit {core.HOSTED.max_total // 1024} KB).")
    try:
        req = MockReq.model_validate_json(raw or b"{}")
        core.check_limits(req, core.HOSTED)
    except ValidationError as e:
        first = e.errors()[0] if e.errors() else {}
        where = ".".join(str(x) for x in first.get("loc", ()))
        msg = str(first.get("msg", "Not a valid mock.")).removeprefix("Value error, ")
        return None, _err(request, 422, f"{msg} ({where})" if where else msg)
    except ValueError as e:
        return None, _err(request, 422, str(e))
    return req, None


def _token(request: Request) -> str:
    auth = request.headers.get("authorization", "")
    if auth[:7].lower() == "bearer ":
        return auth[7:].strip()
    return request.headers.get("x-mock-token", "").strip()


def _owned(con, request: Request, mock_id: str):
    """The mock's row when the request carries its token, else an error response."""
    if not ID_RE.match(mock_id):
        return None, _err(request, 404, "No such mock.")
    row = con.execute("SELECT * FROM mocks WHERE id=?", (mock_id,)).fetchone()
    if row is not None and row["expires_at"] <= time.time():
        con.execute("DELETE FROM mocks WHERE id=?", (mock_id,))
        row = None
    if row is None:
        return None, _err(request, 404, "No such mock. It may have expired.")
    given = _token(request)
    if not given or not hmac.compare_digest(_hash(given), row["token_hash"]):
        return None, _err(request, 403, "The manage token is missing or wrong.")
    return row, None


def _view(request: Request, row, token: Optional[str] = None) -> dict:
    out = {"id": row["id"], "name": row["name"], "endpoints": json.loads(row["endpoints"]),
           "url": f"{_base(request)}/mock/{row['id']}", "created_at": _iso(row["created_at"]),
           "updated_at": _iso(row["updated_at"]), "expires_at": _iso(row["expires_at"])}
    if token:
        out["token"] = token
    return out


def _wait(request: Request, bucket: str, limit: int, window: float, message: str):
    wait = _limited(bucket, limit, window)
    return None if wait is None else _err(request, 429, message, {"retry-after": str(wait)})


# ---- management ----

@router.options("/mocks", include_in_schema=False)
@router.options("/mocks/{mock_id}", include_in_schema=False)
async def mocks_preflight(request: Request, mock_id: str = ""):
    return Response(status_code=204, headers=_cors(request))


@router.post("/mocks")
async def create_mock(request: Request):
    owner = _owner(request)
    req, bad = await _read(request)
    if bad:
        return bad
    bad = _wait(request, "create:" + owner, CREATES_PER_HOUR, 3600, "Too many mocks made from this address in the last hour. Try again later.")
    if bad:
        return bad
    now = time.time()
    minutes = req.expires_in_minutes or DEFAULT_MINUTES
    token = secrets.token_urlsafe(24)
    with _con() as con:
        _sweep(con)
        if con.execute("SELECT COUNT(*) FROM mocks WHERE owner=? AND expires_at > ?", (owner, now)).fetchone()[0] >= LIVE_PER_ADDRESS:
            return _err(request, 429, f"This address already has {LIVE_PER_ADDRESS} shareable mocks. Delete some, or let them expire.")
        if con.execute("SELECT COUNT(*) FROM mocks WHERE expires_at > ?", (now,)).fetchone()[0] >= MAX_LIVE:
            return _err(request, 503, "Shareable mocks are full right now. Try again later, or use a mock on this computer.")
        mock_id = secrets.token_hex(8)
        con.execute("INSERT INTO mocks VALUES (?,?,?,?,?,?,?,?)",
                    (mock_id, _hash(token), req.name, json.dumps([e.model_dump() for e in req.endpoints]),
                     now, now, now + minutes * 60, owner))
        row = con.execute("SELECT * FROM mocks WHERE id=?", (mock_id,)).fetchone()
    return _json(request, _view(request, row, token), 201)


@router.get("/mocks/{mock_id}")
async def get_mock(mock_id: str, request: Request):
    bad = _wait(request, "change:" + _owner(request), CHANGES_PER_HOUR, 3600, "Too many requests from this address. Try again later.")
    if bad:
        return bad
    with _con() as con:
        row, bad = _owned(con, request, mock_id)
    return bad or _json(request, _view(request, row))


@router.put("/mocks/{mock_id}")
async def update_mock(mock_id: str, request: Request):
    bad = _wait(request, "change:" + _owner(request), CHANGES_PER_HOUR, 3600, "Too many changes from this address. Try again later.")
    if bad:
        return bad
    req, bad = await _read(request)
    if bad:
        return bad
    now = time.time()
    with _con() as con:
        row, bad = _owned(con, request, mock_id)
        if bad:
            return bad
        expires = now + req.expires_in_minutes * 60 if req.expires_in_minutes else row["expires_at"]
        con.execute("UPDATE mocks SET name=?, endpoints=?, updated_at=?, expires_at=? WHERE id=?",
                    (req.name, json.dumps([e.model_dump() for e in req.endpoints]), now, expires, mock_id))
        row = con.execute("SELECT * FROM mocks WHERE id=?", (mock_id,)).fetchone()
    return _json(request, _view(request, row))


@router.delete("/mocks/{mock_id}")
async def delete_mock(mock_id: str, request: Request):
    bad = _wait(request, "change:" + _owner(request), CHANGES_PER_HOUR, 3600, "Too many changes from this address. Try again later.")
    if bad:
        return bad
    with _con() as con:
        row, bad = _owned(con, request, mock_id)
        if bad:
            return bad
        con.execute("DELETE FROM mocks WHERE id=?", (mock_id,))
    return _json(request, {"ok": True})


# ---- the mocks themselves ----

_ALL = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]


@serve_router.api_route("/mock/{mock_id}", methods=_ALL, include_in_schema=False)
@serve_router.api_route("/mock/{mock_id}/{path:path}", methods=_ALL, include_in_schema=False)
async def serve_mock(mock_id: str, request: Request, path: str = ""):
    if _preflight(request):
        return Response(status_code=204, headers=_cors(request))
    wait = _limited("call:" + _owner(request), CALLS_PER_MINUTE_ADDRESS, 60)
    if wait is None and ID_RE.match(mock_id):
        wait = _limited("mock:" + mock_id, CALLS_PER_MINUTE_MOCK, 60)
    if wait is not None:
        return _with_cors(request, core.json_reply(429, "Too many calls to this mock. Wait a minute.", [("retry-after", str(wait))]))
    if not ID_RE.match(mock_id):
        return _with_cors(request, core.json_reply(404, "No such mock."))
    with _con() as con:
        _sweep(con)
        row = con.execute("SELECT endpoints, expires_at FROM mocks WHERE id=?", (mock_id,)).fetchone()
        if row is not None and row["expires_at"] <= time.time():
            con.execute("DELETE FROM mocks WHERE id=?", (mock_id,))
            row = None
    if row is None:
        return _with_cors(request, core.json_reply(404, "No such mock. It may have expired."))
    endpoints = [core.Endpoint.model_validate(e) for e in json.loads(row["endpoints"])]
    return _with_cors(request, await core.serve(request, endpoints, path, core.HOSTED))
