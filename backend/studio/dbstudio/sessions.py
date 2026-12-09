"""Open database connections, kept between requests and closed when they are no longer used.

A session is one open connection (and its SSH tunnel), named by the app: one per query tab and one for
the schema tree of each connection. It is closed when:
- the app says so (its tab or the connection was closed, or the connection was edited or deleted),
- it was idle longer than the connection's idle timeout (default IDLE_DEFAULT seconds),
- the engine stops (shutdown handler and atexit),
- the connection's settings or password changed (the next request opens a fresh one).

Statements on one session run one at a time (its lock); `cancel` reaches a running one from another
request. At most MAX_SESSIONS are open, and MAX_PER_CONNECTION to one saved connection; the least
recently used idle one is closed to make room (all busy: the request is refused, 429).

A session whose connection was lost (DbError.lost) is dropped; db_routes.py opens a new one and runs
the statement again when it only reads, so a server restart or a dropped idle connection costs nothing.
"""
from __future__ import annotations

import atexit
import hashlib
import json
import logging
import threading
import time
from typing import Any, Dict, List, Optional

from . import provider_class
from .base import DbError, Provider, RunOpts
from .tunnel import open_tunnel

log = logging.getLogger(__name__)

IDLE_DEFAULT = 15 * 60
MAX_SESSIONS = 64            # open connections in all
MAX_PER_CONNECTION = 8       # open connections to one saved connection (query tabs + the schema tree)
REAP_EVERY = 30


def fingerprint(cfg: Dict[str, Any], secret: Dict[str, str]) -> str:
    """Changes whenever anything that affects the connection changes (the password included, hashed)."""
    keep = {k: v for k, v in cfg.items() if k not in ("name", "folder", "color", "idleMinutes", "id")}
    raw = json.dumps([keep, sorted(secret.items())], sort_keys=True, default=str)
    return hashlib.sha256(raw.encode()).hexdigest()


class Session:
    def __init__(self, sid: str, conn_id: str, fp: str, provider: Provider, tunnel, idle: float):
        self.id, self.conn_id, self.fp = sid, conn_id, fp
        self.provider, self.tunnel, self.idle = provider, tunnel, idle
        self.lock = threading.Lock()
        self.last_used = time.monotonic()
        self.running: Optional[RunOpts] = None
        self.query_id: Optional[str] = None

    def touch(self) -> None:
        self.last_used = time.monotonic()

    def close(self) -> None:
        try:
            self.provider.close()
        except Exception:
            pass
        if self.tunnel is not None:
            self.tunnel.close()


class Sessions:
    def __init__(self):
        self._lock = threading.RLock()
        self._all: Dict[str, Session] = {}
        self._reaper: Optional[threading.Thread] = None
        self._stop = threading.Event()

    def open_provider(self, cfg: Dict[str, Any], secret: Dict[str, str]):
        """A connected provider (and its tunnel), not kept: Test connection and the sessions use it."""
        cls = provider_class(str(cfg.get("kind") or ""))
        tunnel = open_tunnel(cfg, secret, cls.default_port)
        try:
            p = cls(cfg, secret, tunnel.local if tunnel else None)
            p.open()
            return p, tunnel
        except BaseException:
            if tunnel:
                tunnel.close()
            raise

    def get(self, sid: str, cfg: Dict[str, Any], secret: Dict[str, str]) -> Session:
        fp = fingerprint(cfg, secret)
        with self._lock:
            s = self._all.get(sid)
            if s is not None and (s.fp != fp or (s.tunnel is not None and not s.tunnel.alive)):
                if s.lock.locked():
                    raise DbError("A query is still running in this tab. Wait for it or cancel it first.", 409)
                self._all.pop(sid, None)
                s.close()
                s = None
            if s is not None:
                s.touch()
                return s
        provider, tunnel = self.open_provider(cfg, secret)
        idle = float(cfg.get("idleMinutes") or 0) * 60 or IDLE_DEFAULT
        s = Session(sid, str(cfg.get("id") or ""), fp, provider, tunnel, idle)
        with self._lock:
            old = self._all.pop(sid, None)
            if old is not None:
                old.close()
            self._make_room(s.conn_id)
            self._all[sid] = s
        self._start_reaper()
        return s

    def _make_room(self, conn_id: str) -> None:
        def evict(pool: List[Session], what: str) -> None:
            idle = [s for s in pool if not s.lock.locked()]
            if not idle:
                raise DbError(f"Too many {what} are open and all of them are running queries. Wait for one, or close some query tabs.", 429)
            victim = min(idle, key=lambda s: s.last_used)
            self._all.pop(victim.id, None)
            victim.close()
        while True:
            same = [s for s in self._all.values() if s.conn_id == conn_id]
            if len(same) >= MAX_PER_CONNECTION:
                evict(same, "connections to this database")
            elif len(self._all) >= MAX_SESSIONS:
                evict(list(self._all.values()), "database connections")
            else:
                return

    def find(self, sid: str) -> Optional[Session]:
        with self._lock:
            return self._all.get(sid)

    def by_query(self, query_id: str) -> Optional[Session]:
        with self._lock:
            return next((s for s in self._all.values() if s.query_id == query_id), None)

    def drop(self, s: Session) -> None:
        """Forget a session whose connection failed (it is not running anything)."""
        with self._lock:
            if self._all.get(s.id) is s:
                self._all.pop(s.id, None)
        s.close()

    def close(self, sid: str) -> bool:
        with self._lock:
            s = self._all.pop(sid, None)
        if s is None:
            return False
        if s.running is not None:
            s.running.cancelled.set()
            s.provider.cancel()
        s.close()
        return True

    def close_connection(self, conn_id: str) -> int:
        with self._lock:
            ids = [sid for sid, s in self._all.items() if s.conn_id == conn_id]
        return sum(1 for sid in ids if self.close(sid))

    def close_all(self) -> None:
        with self._lock:
            ids = list(self._all)
        for sid in ids:
            self.close(sid)

    def list(self) -> List[Dict[str, Any]]:
        now = time.monotonic()
        with self._lock:
            return [{"sessionId": s.id, "connectionId": s.conn_id, "idleSeconds": int(now - s.last_used), "busy": s.lock.locked()}
                    for s in self._all.values()]

    def reap(self, now: Optional[float] = None) -> int:
        now = time.monotonic() if now is None else now
        with self._lock:
            old = [s for s in self._all.values() if not s.lock.locked() and now - s.last_used > s.idle]
            for s in old:
                self._all.pop(s.id, None)
        for s in old:
            s.close()
        return len(old)

    def _start_reaper(self) -> None:
        if self._reaper is not None and self._reaper.is_alive():
            return

        def loop():
            while not self._stop.wait(REAP_EVERY):
                try:
                    self.reap()
                except Exception:  # pragma: no cover - defensive
                    log.exception("closing idle database connections failed")
        self._reaper = threading.Thread(target=loop, name="devvy-db-idle", daemon=True)
        self._reaper.start()


SESSIONS = Sessions()
atexit.register(SESSIONS.close_all)
