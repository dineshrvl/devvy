"""The company server's front door (ASGI middleware): an allowlist, like public mode, plus sign-in.

    open (no sign-in)  GET /api/ (health), /api/studio/capabilities, /api/company/info, /api/company/auth/*
                       (sign-in steps, rate-limited per address), /api/catalog/* when the catalog is on
    signed in          /api/company/* (me, secrets, sign out, admin), /api/studio/store (that user's
                       saved data), /api/studio/toolhost/* (onboarded tools; admin-only parts are
                       checked by the routes), the file tool areas (DEVVY_COMPANY_FILE_AREAS)
    by role            /api/studio/{http,net,html,latex,exec,ssh} (roles.py `areas`)
    never              everything else: 404 (Docker, the engine's own routes, the keychain, mocks,
                       Database Studio, add-ons, collections of the local engine, schedules, AI tools,
                       pairing, API docs), and every WebSocket

No sign-in: 401 {code: "signin"}. Signed in without the role: 403. A wrong or expired bearer token is
401 (the clients then refresh it or sign in again).

CSRF: requests signed in by the session cookie (or the proxy's header, which the browser also sends
by itself) must carry X-Devvy-CSRF on every method that changes something: the session's CSRF token
(cookie) or any value (proxy: a custom header cannot be sent cross-site without a CORS preflight,
which only the app's origin passes). An Origin header, when present, must be an allowed origin.
Bearer tokens are never sent by a browser on its own, so they need neither.

Also: per-user request rate (DEVVY_COMPANY_REQUESTS_PER_MINUTE), request body limit
(DEVVY_COMPANY_MAX_UPLOAD_MB, Content-Length required).
"""
from __future__ import annotations

import hmac
from typing import Optional, Tuple

import catalog_server
from public_guard import _capped, _reply

from . import USER_KEY, server
from .config import GRANTABLE_AREAS

OPEN_PATHS = {"/api", "/api/", "/api/studio/capabilities", "/api/company/info"}
AUTH_PREFIX = "/api/company/auth/"
WRITE = {"POST", "PUT", "PATCH", "DELETE"}


def classify(path: str, file_areas) -> Optional[Tuple[str, str]]:
    """('open'|'user'|'area', area) for a path the company server serves, else None."""
    if path in OPEN_PATHS or path.startswith(AUTH_PREFIX):
        return ("open", "")
    if catalog_server.enabled() and (path == "/api/catalog" or path.startswith("/api/catalog/")):
        return ("open", "")
    if path.startswith("/api/company/"):
        return ("user", "")
    if path == "/api/studio/store":
        return ("user", "store")
    if not path.startswith("/api/studio/"):
        return None
    area = path[len("/api/studio/"):].split("/", 1)[0]
    if area == "toolhost" or area in file_areas:
        return ("user", area)
    if area in GRANTABLE_AREAS:
        return ("area", area)
    return None


class CompanyGuard:
    def __init__(self, app, srv=None):
        self.app = app
        self._srv = srv

    @property
    def srv(self):
        return self._srv or server()

    async def __call__(self, scope, receive, send):
        kind = scope.get("type")
        if kind not in ("http", "websocket"):
            return await self.app(scope, receive, send)
        srv = self.srv
        path = scope.get("path", "")
        if kind == "websocket":
            await send({"type": "websocket.close", "code": 1008})
            return
        method = scope.get("method", "GET")
        cls = classify(path, srv.cfg.file_areas)
        if cls is None:
            return await _reply(send, 404, {"detail": "Not found"})
        if method == "OPTIONS":
            return await self.app(scope, receive, send)
        ip = srv.ip(scope)
        user = srv.identify(scope)
        if user:
            scope[USER_KEY] = user
            scope["devvy_auth"] = f"company-{user['kind']}"
        if cls[0] == "open":
            if path.startswith(AUTH_PREFIX):
                wait = srv.auth_hits.hit(ip)
                if wait is not None:
                    return await _reply(send, 429, {"detail": "Too many sign-in requests. Try again shortly."}, extra=[(b"retry-after", str(wait).encode())])
            return await self._body_limited(scope, receive, send, method)
        if not user:
            return await _reply(send, 401, {"detail": {"message": "Sign in to the company server first.", "code": "signin"}},
                                extra=[(b"www-authenticate", b'Bearer realm="devvy"')])
        if cls[0] == "area" and not srv.area_allowed(user, cls[1]):
            return await _reply(send, 403, {"detail": {"message": "Your role does not include this tool area. Ask an administrator.", "code": "forbidden"}})
        if method in WRITE and user["kind"] in ("cookie", "proxy"):
            headers = {k.lower(): v for k, v in scope.get("headers") or []}
            origin = headers.get(b"origin", b"").decode("latin-1")
            if origin and origin not in srv.cfg.origins():
                return await _reply(send, 403, {"detail": {"message": "This request comes from a page the company server does not serve.", "code": "csrf"}})
            given = headers.get(b"x-devvy-csrf", b"").decode("latin-1")
            ok = bool(given) and (user["kind"] == "proxy" or hmac.compare_digest(given, user["csrf"]))
            if not ok:
                return await _reply(send, 403, {"detail": {"message": "The request is missing its CSRF token. Reload the page.", "code": "csrf"}})
        wait = srv.requests.hit(user["id"])
        if wait is not None:
            return await _reply(send, 429, {"detail": "Too many requests. Try again shortly."}, extra=[(b"retry-after", str(wait).encode())])
        return await self._body_limited(scope, receive, send, method)

    async def _body_limited(self, scope, receive, send, method):
        if method in ("POST", "PUT", "PATCH"):
            limit = self.srv.cfg.max_upload_mb * 1024 * 1024
            length = None
            for name, value in scope.get("headers") or []:
                if name.lower() == b"content-length":
                    try:
                        length = int(value)
                    except ValueError:
                        return await _reply(send, 400, {"detail": "Bad Content-Length."})
            if length is None:
                return await _reply(send, 411, {"detail": "Content-Length required."})
            if length > limit:
                return await _reply(send, 413, {"detail": f"The request is larger than the server's limit ({self.srv.cfg.max_upload_mb} MB)."})
            receive = _capped(receive, limit)
        return await self.app(scope, receive, send)
