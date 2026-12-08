"""The caller's address, and a small in-memory rate limiter with bounded memory.

Shared by the public file-tool server (public_guard.py, stats/) and the licence server
(licensing/*), so every limit keys on the same address.

Address: behind our reverse proxies (trust_proxy), each proxy appends the address it saw to
X-Forwarded-For. Our proxies have private addresses, so the last public entry, read from the
right, is the caller; entries before it are whatever the caller sent and are ignored. Entries that
are not IP addresses are skipped. Without trust_proxy, or with no public entry, the address of the
connection is used. When every entry is private, the one nearest our proxy is used.
"""
from __future__ import annotations

import ipaddress
import threading
import time
from collections import OrderedDict, deque
from typing import Callable, Deque, Optional


def _ip(text: str):
    try:
        return ipaddress.ip_address(text.strip().strip("[]"))
    except ValueError:
        return None


def is_internal(addr: str) -> bool:
    """A private, loopback or link-local address (one of our proxies, never a visitor)."""
    ip = _ip(addr)
    return bool(ip is not None and (ip.is_private or ip.is_loopback or ip.is_link_local))


def from_forwarded(value: str) -> Optional[str]:
    """The last public address in an X-Forwarded-For value; with none, the last address
    (the caller is inside the private network, as seen by the nearest proxy); else None."""
    found = [ip for ip in (_ip(p) for p in (value or "").split(",") if p.strip()) if ip is not None]
    for ip in reversed(found):
        if not (ip.is_private or ip.is_loopback or ip.is_link_local):
            return str(ip)
    return str(found[-1]) if found else None


def client_ip(scope, trust_proxy: bool) -> str:
    """The caller's address from an ASGI scope."""
    if trust_proxy:
        values = [v.decode("latin-1") for k, v in scope.get("headers") or [] if k.lower() == b"x-forwarded-for"]
        found = from_forwarded(",".join(values)) if values else None
        if found:
            return found
    peer = scope.get("client")
    return peer[0] if peer else "unknown"


def request_ip(request, trust_proxy: bool = True) -> str:
    """The caller's address for a Starlette/FastAPI request (the licence server is always behind our proxy)."""
    return client_ip(request.scope, trust_proxy)


class Limiter:
    """At most `limit` events per `window` seconds per key, in memory.

    Memory is bounded: keys whose events have all expired are dropped, and when more than
    `max_keys` keys are held the least recently used are dropped first. A full table never
    resets everyone's count at once.
    """

    def __init__(self, limit: int, window: float, max_keys: int = 50_000,
                 clock: Callable[[], float] = time.monotonic):
        self.limit = limit
        self.window = window
        self.max_keys = max(1, max_keys)
        self.clock = clock
        self._hits: "OrderedDict[str, Deque[float]]" = OrderedDict()
        self._lock = threading.Lock()
        self._swept = clock()
        self._longest = window

    def __len__(self) -> int:
        return len(self._hits)

    def _trim(self, q: Deque[float], now: float, window: float) -> None:
        while q and now - q[0] >= window:
            q.popleft()

    def _sweep(self, now: float) -> None:
        """Drop keys with no recent events (at most once per window, so a hit stays cheap)."""
        if now - self._swept < self._longest:
            return
        self._swept = now
        for k in [k for k, q in self._hits.items() if not q or now - q[-1] >= self._longest]:
            del self._hits[k]

    def hit(self, key: str, limit: Optional[int] = None, window: Optional[float] = None) -> Optional[int]:
        """Count one event for `key`. Returns None when allowed, else the seconds to wait (the event is not counted)."""
        limit = self.limit if limit is None else limit
        window = self.window if window is None else window
        with self._lock:
            self._longest = max(self._longest, window)
            now = self.clock()
            q = self._hits.get(key)
            if q is None:
                q = self._hits[key] = deque()
            else:
                self._hits.move_to_end(key)
            self._trim(q, now, window)
            if len(q) >= limit:
                return int(window - (now - q[0])) + 1
            q.append(now)
            self._sweep(now)
            while len(self._hits) > self.max_keys:
                self._hits.popitem(last=False)
            return None

    def clear(self) -> None:
        with self._lock:
            self._hits.clear()
