"""
Pairing: lets the Devvy web app (https://app.thedevvy.com) use the engine on this computer, once
the user has allowed it in the desktop app or VS Code. See docs/guide/web-app-local.md.

How it works:

1. The web page finds the engine on a fixed discovery port on 127.0.0.1 (PAIR_PORTS, the first
   one free when the engine started; engine.py) and calls GET /api/pair/hello.
2. It asks to pair: POST /api/pair/request. The engine answers only pages whose Origin is in the
   allowlist (DEFAULT_ORIGINS, or DEVVY_PAIR_ORIGINS), at most RATE_MAX times a minute per origin,
   and only when a Devvy app is there to ask the user (a "prompter", see below). It returns a
   request id (a random secret) and a short code that the page shows.
3. The engine grants nothing itself. A Devvy app holding the engine key (the desktop app, or the
   VS Code extension when the desktop app is not running) long-polls GET /api/pair/admin/pending,
   asks the user with a native prompt that shows the origin and the same code, and answers
   POST /api/pair/admin/decide.
4. On Allow the engine makes a random token, keeps only its SHA-256 (paired.json in the data dir,
   readable only by the user) and hands the token once to the page polling
   GET /api/pair/status/<request id> from the same origin.
5. The page sends the token in the X-Devvy-Pair header (never a cookie). engine_guard.py accepts it
   in place of the engine key when the request's Origin is the origin it was issued to. Pairing
   admin routes (/api/pair/admin/*) are refused to paired pages: they need the engine key.
   Tokens unused for TOKEN_IDLE_DAYS days expire; the user can revoke any of them.

PairCors (outermost middleware) answers CORS for allowlisted origins only, including Chrome's
Private Network Access preflight (before Chrome 142). Chrome's Local Network Access, which
replaced it, sends no special preflight: the browser asks the user to allow the site, and the
answers (GET /api/pair/hello included) still need the CORS headers added here. Other origins keep the engine's usual CORS. None of this exists
in public mode (public_guard.py) or on a remote runner.
"""
from __future__ import annotations

import asyncio
import hashlib
import hmac
import json
import os
import re
import secrets
import time
from collections import defaultdict, deque
from pathlib import Path
from typing import Callable, Deque, Dict, List, Optional

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel

DEFAULT_ORIGINS = ("https://app.thedevvy.com",)
PAIR_PORTS = (47700, 47701, 47702)
TOKEN_HEADER = b"x-devvy-pair"
TOKEN_PREFIX = "dvp_"
REQUEST_TTL = 120            # seconds a pairing request waits for the user
TOKEN_IDLE_DAYS = 90         # a token unused this long expires
PROMPTER_TTL = 40            # an app that polled this recently can still ask the user
RATE_WINDOW = 60
RATE_MAX = 5                 # pairing requests per origin per RATE_WINDOW
MAX_PENDING = 3              # pairing requests waiting at once
LAST_USED_EVERY = 3600       # write last_used at most this often
OWNERS = ("desktop", "vscode")
CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"
ADMIN_PREFIX = "/api/pair/admin"
_ORIGIN_RE = re.compile(r"^https?://[a-z0-9.\-\[\]:]+$")


def enabled() -> bool:
    """On in the local engine only: with an engine key, not remote, not public, not turned off."""
    return (bool(os.environ.get("DEVVY_ENGINE_KEY")) and os.environ.get("DEVVY_ENGINE_REMOTE") != "1"
            and os.environ.get("DEVVY_PUBLIC") != "1" and os.environ.get("DEVVY_PAIR") != "0")


def allowed_origins() -> frozenset:
    raw = os.environ.get("DEVVY_PAIR_ORIGINS")
    # The open-source line (DEVVY_LINE=oss) has no web app: no website is allowed unless one is named.
    default = [] if os.environ.get("DEVVY_LINE", "").strip().lower() == "oss" else list(DEFAULT_ORIGINS)
    items = [o.strip().rstrip("/").lower() for o in raw.split(",")] if raw is not None else default
    # Exact origins only: never "*", "null", a path or a wildcard.
    return frozenset(o for o in items if _ORIGIN_RE.match(o) and "*" not in o)


def origin_allowed(origin: Optional[str]) -> bool:
    return bool(origin) and origin.lower() in allowed_origins()


def _hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def browser_label(user_agent: str) -> str:
    ua = user_agent or ""
    name = ("Edge" if "Edg/" in ua else "Opera" if "OPR/" in ua else "Firefox" if "Firefox/" in ua
            else "Chrome" if "Chrome/" in ua or "Chromium/" in ua else "Safari" if "Safari/" in ua else "A browser")
    return f"{name} on this computer"


def _data_dir() -> Path:
    import engine  # stdlib-only module; same data dir as engine.json
    return engine.data_dir()


class PairError(Exception):
    def __init__(self, status: int, code: str, detail: str):
        super().__init__(detail)
        self.status, self.code, self.detail = status, code, detail


# ---------------------------------------------------------------------------------------------
# Paired tokens, on disk (hashes only)

class TokenStore:
    def __init__(self, path: Optional[Path] = None, clock: Callable[[], float] = time.time):
        self._path = path
        self.clock = clock
        self._entries: Optional[List[dict]] = None

    @property
    def path(self) -> Path:
        return self._path or (_data_dir() / "paired.json")

    def _load(self) -> List[dict]:
        if self._entries is None:
            try:
                data = json.loads(self.path.read_text())
                self._entries = [e for e in data.get("tokens", []) if isinstance(e, dict) and e.get("hash")]
            except Exception:
                self._entries = []
        self._prune()
        return self._entries

    def _prune(self) -> None:
        limit = self.clock() - TOKEN_IDLE_DAYS * 86400
        before = len(self._entries or [])
        self._entries = [e for e in (self._entries or []) if e.get("last_used", e.get("created", 0)) >= limit]
        if len(self._entries) != before:
            self._save()

    def _save(self) -> None:
        path = self.path
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp = path.with_name(path.name + ".tmp")
        fd = os.open(str(tmp), os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "w") as f:
            f.write(json.dumps({"tokens": self._entries or []}, indent=2))
        os.replace(tmp, path)

    def issue(self, origin: str, label: str) -> tuple[str, dict]:
        entries = self._load()
        token = TOKEN_PREFIX + secrets.token_urlsafe(32)
        now = int(self.clock())
        entry = {"id": secrets.token_hex(8), "hash": _hash(token), "origin": origin, "label": label,
                 "created": now, "last_used": now}
        entries.append(entry)
        self._save()
        return token, entry

    def find(self, token: str) -> Optional[dict]:
        if not token or not token.startswith(TOKEN_PREFIX):
            return None
        h = _hash(token)
        match = None
        for e in self._load():
            if hmac.compare_digest(e["hash"], h):
                match = e
        return match

    def check(self, token: str, origin: Optional[str]) -> tuple[str, Optional[dict]]:
        """'ok', 'unknown' (no such token, expired or revoked) or 'mismatch' (another origin)."""
        e = self.find(token)
        if not e:
            return "unknown", None
        if not origin or origin.lower() != e["origin"] or not origin_allowed(origin):
            return "mismatch", e
        now = int(self.clock())
        if now - e.get("last_used", 0) >= LAST_USED_EVERY:
            e["last_used"] = now
            self._save()
        return "ok", e

    def list(self) -> List[dict]:
        return [{k: v for k, v in e.items() if k != "hash"} for e in self._load()]

    def revoke(self, token_id: str) -> bool:
        entries = self._load()
        keep = [e for e in entries if e["id"] != token_id]
        if len(keep) == len(entries):
            return False
        self._entries = keep
        self._save()
        return True


# ---------------------------------------------------------------------------------------------
# Pairing requests, in memory

class Broker:
    def __init__(self, store: TokenStore, clock: Callable[[], float] = time.time):
        self.store = store
        self.clock = clock
        self.requests: Dict[str, dict] = {}
        self.prompters: Dict[str, float] = {}
        self.hits: Dict[str, Deque[float]] = defaultdict(deque)
        self._changed: Optional[asyncio.Event] = None

    def _event(self) -> asyncio.Event:
        if self._changed is None:
            self._changed = asyncio.Event()
        return self._changed

    def _notify(self) -> None:
        if self._changed is not None:
            self._changed.set()
            self._changed = asyncio.Event()

    def _expire(self) -> None:
        now = self.clock()
        for rid, r in list(self.requests.items()):
            if r["state"] == "pending" and now - r["created"] > REQUEST_TTL:
                r["state"] = "expired"
            if now - r["created"] > REQUEST_TTL * 2:
                del self.requests[rid]

    def seen(self, owner: str) -> None:
        self.prompters[owner] = self.clock()

    def prompter(self) -> Optional[str]:
        """Who asks the user now: the desktop app if it is there, else VS Code, else nobody."""
        now = self.clock()
        for owner in OWNERS:
            if now - self.prompters.get(owner, -1e9) <= PROMPTER_TTL:
                return owner
        return None

    def request(self, origin: Optional[str], label: str) -> dict:
        if not origin_allowed(origin):
            raise PairError(403, "pair_origin_not_allowed", "This website may not connect to Devvy on this computer.")
        origin = origin.lower()
        now = self.clock()
        q = self.hits[origin]
        while q and now - q[0] > RATE_WINDOW:
            q.popleft()
        if len(q) >= RATE_MAX:
            raise PairError(429, "pair_rate_limited", "Too many connection requests. Wait a minute and try again.")
        q.append(now)
        self._expire()
        if not self.prompter():
            raise PairError(409, "pair_no_prompt", "Open the Devvy desktop app (or VS Code with the Devvy extension) on this computer, then try again: it asks you to allow the connection.")
        if sum(1 for r in self.requests.values() if r["state"] == "pending") >= MAX_PENDING:
            raise PairError(429, "pair_busy", "Other connection requests are waiting. Answer them in Devvy first.")
        rid = secrets.token_urlsafe(18)
        code = "".join(secrets.choice(CODE_ALPHABET) for _ in range(6))
        r = {"id": rid, "code": f"{code[:3]}-{code[3:]}", "origin": origin, "label": label[:80],
             "created": now, "state": "pending", "token": None}
        self.requests[rid] = r
        self._notify()
        return {"id": rid, "code": r["code"], "expires_in": REQUEST_TTL, "prompter": self.prompter()}

    def status(self, rid: str, origin: Optional[str]) -> dict:
        self._expire()
        r = self.requests.get(rid)
        # Same answer for "no such request" and "another origin's request".
        if not r or not origin or origin.lower() != r["origin"]:
            raise PairError(404, "pair_unknown", "No such connection request.")
        out = {"state": r["state"], "code": r["code"]}
        if r["state"] == "allowed" and r["token"]:
            out["token"] = r["token"]
            r["token"] = None          # handed out once
            r["state"] = "done"
        return out

    def pending(self) -> List[dict]:
        self._expire()
        return [{k: r[k] for k in ("id", "code", "origin", "label", "created")} for r in self.requests.values() if r["state"] == "pending"]

    async def wait_pending(self, owner: str, wait: float) -> List[dict]:
        """Long poll: pending requests for this owner, as soon as there are any (or after `wait`)."""
        deadline = self.clock() + wait
        while True:
            self.seen(owner)
            items = self.pending() if self.prompter() == owner else []
            remaining = deadline - self.clock()
            if items or remaining <= 0:
                return items
            try:
                await asyncio.wait_for(self._event().wait(), timeout=min(remaining, 5))
            except asyncio.TimeoutError:
                pass

    def decide(self, rid: str, allow: bool) -> dict:
        self._expire()
        r = self.requests.get(rid)
        if not r:
            raise PairError(404, "pair_unknown", "No such connection request.")
        if r["state"] != "pending":
            raise PairError(409, "pair_decided", f"This request is already {r['state']}.")
        if allow:
            token, entry = self.store.issue(r["origin"], r["label"])
            r["token"], r["state"] = token, "allowed"
            result = {"state": "allowed", "token_id": entry["id"]}
        else:
            r["state"] = "denied"
            result = {"state": "denied"}
        self._notify()
        return result


_broker: Optional[Broker] = None


def broker() -> Broker:
    global _broker
    if _broker is None:
        _broker = Broker(TokenStore())
    return _broker


def set_broker(b: Optional[Broker]) -> None:
    """For tests."""
    global _broker
    _broker = b


def check_token(token: str, origin: Optional[str]) -> tuple[str, Optional[dict]]:
    return broker().store.check(token, origin)


# ---------------------------------------------------------------------------------------------
# Routes (mounted under /api by server.py when enabled())

router = APIRouter(prefix="/pair")


def _fail(e: PairError) -> JSONResponse:
    return JSONResponse(status_code=e.status, content={"detail": e.detail, "code": e.code})


def _auth(request: Request) -> Optional[str]:
    return request.scope.get("devvy_auth")


def _admin(request: Request) -> None:
    # engine_guard.py already refuses paired pages here; this is the second lock.
    if _auth(request) != "key":
        raise HTTPException(status_code=403, detail="Only the Devvy apps on this computer can manage connections.")


class PairBody(BaseModel):
    label: Optional[str] = None


class Decision(BaseModel):
    id: str
    allow: bool


@router.get("/hello")
async def hello(request: Request):
    """Discovery. The web app (allowlisted origins only) also learns who started this engine
    (desktop, vscode or manual), so it can say "Found Devvy running in VS Code"."""
    import engine
    out = {"devvy": True, "pairing": True, "version": engine.version()}
    if origin_allowed(request.headers.get("origin")):
        out["owner"] = os.environ.get("DEVVY_ENGINE_OWNER") or "manual"
    return out


@router.post("/request")
async def pair_request(request: Request):
    label = browser_label(request.headers.get("user-agent", ""))
    try:
        return broker().request(request.headers.get("origin"), label)
    except PairError as e:
        return _fail(e)


@router.get("/status/{rid}")
async def pair_status(rid: str, request: Request):
    try:
        return broker().status(rid, request.headers.get("origin"))
    except PairError as e:
        return _fail(e)


@router.get("/me")
async def pair_me(request: Request):
    if _auth(request) != "pair":
        raise HTTPException(status_code=400, detail="Not a paired website.")
    e = request.scope.get("devvy_pair") or {}
    return {"paired": True, "origin": e.get("origin"), "label": e.get("label"), "created": e.get("created")}


@router.delete("/me")
async def pair_forget(request: Request):
    """The web app's Disconnect: the page revokes its own token."""
    if _auth(request) != "pair":
        raise HTTPException(status_code=400, detail="Not a paired website.")
    e = request.scope.get("devvy_pair") or {}
    broker().store.revoke(e.get("id", ""))
    return {"revoked": True}


@router.get("/admin/pending")
async def admin_pending(request: Request, owner: str = "desktop", wait: float = 0):
    _admin(request)
    if owner not in OWNERS:
        raise HTTPException(status_code=400, detail="owner must be desktop or vscode")
    return {"requests": await broker().wait_pending(owner, max(0.0, min(wait, 30.0)))}


@router.post("/admin/decide")
async def admin_decide(body: Decision, request: Request):
    _admin(request)
    try:
        return broker().decide(body.id, body.allow)
    except PairError as e:
        return _fail(e)


@router.get("/admin/tokens")
async def admin_tokens(request: Request):
    _admin(request)
    return {"tokens": broker().store.list(), "origins": sorted(allowed_origins())}


@router.delete("/admin/tokens/{token_id}")
async def admin_revoke(token_id: str, request: Request):
    _admin(request)
    if not broker().store.revoke(token_id):
        raise HTTPException(status_code=404, detail="No such connected website.")
    return {"revoked": True}


# ---------------------------------------------------------------------------------------------
# CORS for allowlisted origins (outermost middleware)

PUBLIC_PATHS = ("/api/pair/hello", "/api/pair/request")


class PairCors:
    """CORS for the allowlisted web app origins only; every other origin passes through untouched.

    Security does not rest on CORS: engine_guard.py decides what a request may do. This only lets
    the allowlisted page read the answers (and send the X-Devvy-Pair header), and answers Chrome's
    Private Network Access preflight, which other websites never get."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        headers = {k.lower(): v for k, v in scope.get("headers", [])}
        origin = headers.get(b"origin", b"").decode("latin-1")
        if not origin_allowed(origin):
            return await self.app(scope, receive, send)
        if scope.get("method") == "OPTIONS" and b"access-control-request-method" in headers:
            out = [(b"access-control-allow-origin", origin.encode()), (b"vary", b"Origin"),
                   (b"access-control-allow-methods", b"GET, POST, PUT, PATCH, DELETE, OPTIONS"),
                   (b"access-control-allow-headers", headers.get(b"access-control-request-headers", b"content-type, x-devvy-pair")),
                   (b"access-control-max-age", b"600"), (b"content-length", b"0")]
            if headers.get(b"access-control-request-private-network", b"").lower() == b"true":
                out.append((b"access-control-allow-private-network", b"true"))
            await send({"type": "http.response.start", "status": 204, "headers": out})
            await send({"type": "http.response.body", "body": b""})
            return

        async def send_with_cors(message):
            if message["type"] == "http.response.start":
                kept = [(k, v) for k, v in message.get("headers", []) if not k.lower().startswith(b"access-control-") and k.lower() != b"vary"]
                kept += [(b"access-control-allow-origin", origin.encode()), (b"vary", b"Origin"),
                         (b"access-control-expose-headers", b"*")]
                message = {**message, "headers": kept}
            await send(message)

        return await self.app(scope, receive, send_with_cors)
