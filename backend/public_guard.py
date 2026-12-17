"""
Public mode: what the backend may do when it is reachable from the internet (DEVVY_PUBLIC=1).

The backend was written for one person on their own computer. It can run shell commands, drive
Docker, read local files, proxy any HTTP request and hold cloud accounts. On a public server none
of that may be reachable, so public mode is an allowlist: only the file-processing tool routes
the hosted app needs are served, and every other path answers 404, whatever is added later.

Also in public mode:
- usage stats (stats/): /api/hit and /api/hit.gif (counting), /api/usage (opt-in usage counts
  from the apps) and /api/stats, /api/stats.csv (reading, token only), exactly these paths; their bodies are limited to STATS_MAX_BYTES and
  they do not use up the upload allowance (stats/router.py limits hits per client itself),
- /api/releases/latest.json (releases_feed.py): the newest desktop release, for the website's
  /releases/latest.json,
- a request body limit (Content-Length is required for uploads),
- a per-client limit on uploads (POST, PUT, PATCH) per hour,
- no API docs (/docs, /openapi.json).

Settings (environment variables):
    DEVVY_PUBLIC=1                       turn public mode on
    DEVVY_PUBLIC_ALLOW=media,pdf,...     tool areas under /api/studio to serve
                                         (default: media,pdf,office,ocr,image)
    DEVVY_PUBLIC_MAX_UPLOAD_MB=100       largest request body
    DEVVY_PUBLIC_UPLOADS_PER_HOUR=60     uploads per client per hour (0 = no limit)
    DEVVY_TRUST_PROXY=1                  take the client address from X-Forwarded-For
                                         (set when a reverse proxy such as Caddy is in front)

Code and remote access (exec, ssh, http), the app's saved data and secret variables (store, secrets),
local mock APIs (mock), Database Studio (db), the Mail Catcher (mail) and add-on downloads (addons)
are never served, whatever DEVVY_PUBLIC_ALLOW says. Shareable mocks are served by the licence server (licensing/mocks.py).
HTML to PDF (html) and LaTeX (latex) are not allowed by default: both let a document read
files on the server (Chrome loads local file:// pages; TeX can \\input any readable file).
Enable them only once they run in a sandbox with nothing secret readable.
"""
from __future__ import annotations

import json
import os
import time
from typing import Callable, Iterable, Optional

from ratelimit import Limiter, client_ip  # noqa: F401  (client_ip is used by stats/router.py)

DEFAULT_ALLOW = ("media", "pdf", "office", "ocr", "image")
# Usage stats (see stats/__init__.py). Exact paths only: nothing under them is reachable.
STATS_PATHS = frozenset({"/api/hit", "/api/hit.gif", "/api/usage", "/api/stats", "/api/stats.csv"})
STATS_MAX_BYTES = 4096
# The newest desktop release (releases_feed.py), which the website serves as /releases/latest.json. Read only.
RELEASES_PATHS = frozenset({"/api/releases/latest.json"})
# Areas that run code or reach other machines for the caller. Never served publicly, even if
# DEVVY_PUBLIC_ALLOW names them: exec (Python and shell steps), ssh, http (the request proxy),
# store (the app's saved data on this computer: the public server keeps no one's data), secrets
# (secret variable values in the keychain of this computer, studio/secrets_routes.py) and
# mock (local mock APIs: they would let anyone host content on the app's own address) and db
# (Database Studio, studio/db_routes.py: it connects to databases and keeps their passwords) and
# addons (packages the engine downloads on first use, addons.py), net (ping, traceroute, DNS,
# port and TLS checks from this computer, studio/net_routes.py) and toolhost (onboarded tools: it
# starts programs and containers, studio/toolhost.py) and dataframe (DataFrame Studio and SQL on
# Files run Python on this computer, studio/dataframe_routes.py) and mail (the Mail Catcher's SMTP
# listener and the messages it caught, studio/mail_routes.py: a catcher reachable from the internet
# would be an open mailbox of other people's mail).
NEVER_PUBLIC = ("exec", "ssh", "http", "store", "secrets", "mock", "db", "addons", "net", "toolhost", "dataframe", "mail")
# An organisation's tool catalog (catalog_server.py), served only when DEVVY_CATALOG_DIR is set:
# reading is public (the catalog is signed), publishing needs the catalog's own token.
CATALOG_PREFIX = "/api/catalog"


def catalog_enabled() -> bool:
    return bool(os.environ.get("DEVVY_CATALOG_DIR"))
WRITE_METHODS = {"POST", "PUT", "PATCH"}


def enabled() -> bool:
    return os.environ.get("DEVVY_PUBLIC") == "1"


def _int_env(name: str, default: int) -> int:
    try:
        return int(os.environ.get(name, default))
    except ValueError:
        return default


class PublicGuard:
    """ASGI middleware enforcing public mode. Handles HTTP and WebSocket scopes."""

    def __init__(self, app, allow: Optional[Iterable[str]] = None, max_upload_mb: Optional[int] = None,
                 uploads_per_hour: Optional[int] = None, trust_proxy: Optional[bool] = None,
                 clock: Callable[[], float] = time.monotonic):
        self.app = app
        areas = allow if allow is not None else [a.strip() for a in os.environ.get("DEVVY_PUBLIC_ALLOW", ",".join(DEFAULT_ALLOW)).split(",")]
        self.areas = tuple(sorted({a for a in areas if a and a.isidentifier() and a not in NEVER_PUBLIC}))
        self.max_bytes = (max_upload_mb if max_upload_mb is not None else _int_env("DEVVY_PUBLIC_MAX_UPLOAD_MB", 100)) * 1024 * 1024
        self.per_hour = uploads_per_hour if uploads_per_hour is not None else _int_env("DEVVY_PUBLIC_UPLOADS_PER_HOUR", 60)
        self.trust_proxy = trust_proxy if trust_proxy is not None else os.environ.get("DEVVY_TRUST_PROXY") == "1"
        self.clock = clock
        self.limiter = Limiter(max(1, self.per_hour), 3600, max_keys=50_000, clock=clock)

    # ---- policy ----

    def allowed(self, path: str) -> bool:
        if path in ("/api", "/api/", "/api/studio/capabilities") or path in STATS_PATHS or path in RELEASES_PATHS:
            return True
        if catalog_enabled() and (path == CATALOG_PREFIX or path.startswith(CATALOG_PREFIX + "/")):
            return True
        for area in self.areas:
            prefix = f"/api/studio/{area}"
            if path == prefix or path.startswith(prefix + "/"):
                return True
        return False

    def client(self, scope) -> str:
        return client_ip(scope, self.trust_proxy)

    def over_limit(self, who: str) -> Optional[int]:
        """Seconds to wait if `who` has used up the hour's uploads, else None (and the upload is counted)."""
        if self.per_hour <= 0:
            return None
        return self.limiter.hit(who)

    # ---- ASGI ----

    async def __call__(self, scope, receive, send):
        kind = scope.get("type")
        if kind not in ("http", "websocket"):
            return await self.app(scope, receive, send)
        path = scope.get("path", "")
        if not self.allowed(path):
            if kind == "websocket":
                await send({"type": "websocket.close", "code": 1008})
                return
            return await _reply(send, 404, {"detail": "Not found"})
        if kind == "websocket":
            return await self.app(scope, receive, send)

        method = scope.get("method", "GET")
        if path in STATS_PATHS:
            if method in WRITE_METHODS:
                length = _content_length(scope)
                if length is None or length < 0:
                    return await _reply(send, 411, {"detail": "Content-Length required."})
                if length > STATS_MAX_BYTES:
                    return await _reply(send, 413, {"detail": "Too large."})
                receive = _capped(receive, STATS_MAX_BYTES)
            return await self.app(scope, receive, send)
        if method in WRITE_METHODS:
            length = None
            for name, value in scope.get("headers") or []:
                if name == b"content-length":
                    try:
                        length = int(value)
                    except ValueError:
                        return await _reply(send, 400, {"detail": "Bad Content-Length."})
            if length is None:
                return await _reply(send, 411, {"detail": "Uploads must say how large they are (Content-Length)."})
            if length > self.max_bytes:
                mb = self.max_bytes // (1024 * 1024)
                return await _reply(send, 413, {"detail": f"This file is too large for the online tools (limit {mb} MB). The desktop app has no limit."})
            wait = self.over_limit(self.client(scope))
            if wait is not None:
                return await _reply(send, 429, {"detail": "Too many files processed from this address in the last hour. Try again later, or use the desktop app."},
                                    extra=[(b"retry-after", str(wait).encode())])
            receive = _capped(receive, self.max_bytes)
        return await self.app(scope, receive, send)


def _content_length(scope) -> Optional[int]:
    for name, value in scope.get("headers") or []:
        if name == b"content-length":
            try:
                return int(value)
            except ValueError:
                return -1
    return None


def _capped(receive, limit: int):
    """Stop reading a body that turns out larger than its Content-Length said."""
    seen = 0

    async def wrapped():
        nonlocal seen
        message = await receive()
        if message.get("type") == "http.request":
            seen += len(message.get("body", b""))
            if seen > limit:
                raise ValueError("Request body larger than the public upload limit.")
        return message
    return wrapped


async def _reply(send, status: int, body: dict, extra=None):
    data = json.dumps(body).encode()
    headers = [(b"content-type", b"application/json"), (b"content-length", str(len(data)).encode())] + (extra or [])
    await send({"type": "http.response.start", "status": status, "headers": headers})
    await send({"type": "http.response.body", "body": data})
