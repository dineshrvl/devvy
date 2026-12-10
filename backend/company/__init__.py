"""Company server mode (DEVVY_COMPANY_SERVER=1): the backend on a company's own server, for its
signed-in employees. See docs/guide/company-server.md.

It is the third way the backend runs, next to the local engine (one person, their own computer) and
the public server (anonymous, file tools only, public_guard.py):

- Everyone signs in first: OIDC (oidc.py) or a trusted reverse proxy's header. The web app uses an
  HttpOnly session cookie with a CSRF token; the desktop app and VS Code get a short-lived bearer
  token through a browser sign-in (the device flow, routes.py), kept in the OS keychain.
- Signed in, people may use what public mode never serves: onboarded tools (studio/toolhost.py, run
  by runs.py with per-user limits and isolated run folders) and the engine areas their roles grant
  (roles.py). Everything else (Docker, the engine's own routes, the keychain, local mocks,
  Database Studio, AI tools, pairing) answers 404, as in public mode (guard.py is an allowlist).
- Each user's saved app data (studio/store_routes.py items, scoped per user) and secret values
  (encrypted at rest, never sent back) are kept in one SQLite file (db.py).
- Every run, sign-in and admin change goes to the audit log (who, what, when; never payloads).

Never on the public Devvy servers: config.load() refuses DEVVY_PUBLIC=1, and refuses to start at all
without sign-in configured.
"""
from __future__ import annotations

import secrets as pysecrets
import time
from http.cookies import SimpleCookie
from typing import Any, Dict, Optional

from fastapi import HTTPException, Request

from ratelimit import Limiter, client_ip

from .config import Config, ConfigError, enabled, load  # noqa: F401
from .crypto import Keys
from .db import Database
from .roles import Access, Roles

USER_KEY = "devvy_user"


class Server:
    def __init__(self, cfg: Config, transport=None, clock=time.time):
        from .oidc import Provider
        self.cfg = cfg
        self.clock = clock
        self.keys = Keys(cfg.secret_key)
        self.db = Database(cfg.data_dir / "company.db")
        self.roles = Roles(cfg)
        self.provider = Provider(cfg, transport=transport, clock=clock) if cfg.auth == "oidc" else None
        self.requests = Limiter(cfg.requests_per_minute, 60, max_keys=100_000)
        self.auth_hits = Limiter(60, 60, max_keys=100_000)
        self.run_hits = Limiter(cfg.runs_per_minute, 60, max_keys=100_000)
        self._proxy_cache: Dict[tuple, tuple] = {}
        self._pruned = 0.0

    # ------------------------------------------------------------------ who is calling

    def peer(self, scope) -> str:
        c = scope.get("client")
        return c[0] if c else ""

    def ip(self, scope) -> str:
        """The caller's address: from X-Forwarded-For only when the connection comes from a trusted proxy."""
        return client_ip(scope, self.cfg.proxy_trusted(self.peer(scope)))

    def _user(self, uid: str, kind: str, digest: str = "", csrf: str = "", expires: float = 0) -> Optional[Dict[str, Any]]:
        u = self.db.user(uid)
        if not u:
            return None
        u.update(kind=kind, session=digest, csrf=csrf, expires=expires, access=self.roles.access(u["email"], u["groups"]))
        return u

    def identify(self, scope) -> Optional[Dict[str, Any]]:
        headers = {k.lower(): v for k, v in scope.get("headers") or []}
        now = self.clock()
        auth = headers.get(b"authorization", b"").decode("latin-1")
        if auth[:7].lower() == "bearer ":
            d = self.keys.digest(auth[7:].strip())
            row = self.db.one("SELECT user_id, expires FROM sessions WHERE digest=? AND kind='token'", (d,))
            # A wrong or expired token is no identity at all (401), never a fallback to a cookie.
            return self._user(row[0], "token", d, "", row[1]) if row and row[1] > now else None
        cookie = headers.get(b"cookie")
        if cookie:
            jar = SimpleCookie()
            try:
                jar.load(cookie.decode("latin-1"))
            except Exception:
                jar = SimpleCookie()
            m = jar.get(self.cfg.cookie_name)
            if m and m.value:
                d = self.keys.digest(m.value)
                row = self.db.one("SELECT user_id, expires, csrf FROM sessions WHERE digest=? AND kind='cookie'", (d,))
                if row and row[1] > now:
                    return self._user(row[0], "cookie", d, row[2], row[1])
        if self.cfg.auth == "proxy" and self.cfg.proxy_trusted(self.peer(scope)):
            name = headers.get(self.cfg.proxy_user_header.encode(), b"").decode("utf-8", "replace").strip()
            if name:
                email = headers.get(self.cfg.proxy_email_header.encode(), b"").decode("utf-8", "replace").strip() or (name if "@" in name else "")
                groups = [g.strip() for g in headers.get(self.cfg.proxy_groups_header.encode(), b"").decode("utf-8", "replace").split(",") if g.strip()][:500]
                if not self.domain_ok(email):
                    return None
                key = (name, email, tuple(groups))
                hit = self._proxy_cache.get(key)
                if hit and now - hit[1] < 60:
                    uid = hit[0]
                else:
                    uid = self.db.upsert_user(f"proxy|{name}", email.lower(), name, groups)
                    if len(self._proxy_cache) > 10_000:
                        self._proxy_cache.clear()
                    self._proxy_cache[key] = (uid, now)
                return self._user(uid, "proxy")
        return None

    def domain_ok(self, email: str) -> bool:
        if not self.cfg.allowed_domains:
            return True
        return "@" in email and email.rsplit("@", 1)[1].lower() in self.cfg.allowed_domains

    # ------------------------------------------------------------------ sessions

    def new_session(self, uid: str, kind: str, client: str = "", login_at: Optional[float] = None) -> Dict[str, Any]:
        now = self.clock()
        token = pysecrets.token_urlsafe(32)
        csrf = pysecrets.token_urlsafe(24) if kind == "cookie" else ""
        life = self.cfg.session_hours * 3600 if kind == "cookie" else self.cfg.token_minutes * 60
        self.db.run("INSERT INTO sessions (digest, user_id, kind, csrf, created, login_at, expires, client) VALUES (?,?,?,?,?,?,?,?)",
                    (self.keys.digest(token), uid, kind, csrf, now, login_at or now, now + life, client[:40]))
        self.prune()
        return {"token": token, "csrf": csrf, "expires": now + life, "expires_in": int(life)}

    def end_session(self, digest: str) -> None:
        self.db.run("DELETE FROM sessions WHERE digest=?", (digest,))

    def prune(self) -> None:
        if self.clock() - self._pruned > 600:
            self._pruned = self.clock()
            self.db.prune(self.cfg.audit_days)

    def area_allowed(self, user: Dict[str, Any], area: str) -> bool:
        return area in user["access"].areas


_server: Optional[Server] = None


def server() -> Server:
    if _server is None:
        raise RuntimeError("Company mode is not set up.")
    return _server


def configure(cfg: Config, transport=None, clock=time.time) -> Server:
    """Set up the company server (install() at start; tests call it with their own settings)."""
    global _server
    if _server is not None:
        try:
            _server.db.close()
        except Exception:
            pass
    _server = Server(cfg, transport=transport, clock=clock)
    return _server


def reset() -> None:
    global _server
    if _server is not None:
        _server.db.close()
    _server = None


def active() -> bool:
    """Company mode is on and set up (routes ask this; DEVVY_COMPANY_SERVER alone is not enough)."""
    return _server is not None and enabled()


def user_of(request: Request, admin: bool = False) -> Dict[str, Any]:
    """The signed-in user (guard.py identified them); 401 without one, 403 when `admin` and not an admin."""
    u = request.scope.get(USER_KEY)
    if not u:
        raise HTTPException(401, {"message": "Sign in to the company server first.", "code": "signin"})
    if admin and not u["access"].admin:
        raise HTTPException(403, {"message": "Only an administrator of the company server can do this.", "code": "forbidden"})
    return u


def install(app, api_router) -> Server:
    """At start (server.py): check the settings (raises ConfigError, so the server does not start),
    open the database, mount the routes and the guard."""
    cfg = load()
    srv = configure(cfg)
    from .guard import CompanyGuard
    from .routes import router
    api_router.include_router(router)
    app.add_middleware(CompanyGuard)
    return srv
