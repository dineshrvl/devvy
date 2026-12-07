"""
Engine guard: what keeps the local engine private to the Devvy apps on this computer.

The engine runs shell commands, drives Docker and holds cloud accounts. It listens on 127.0.0.1,
but any web page the user visits can also send requests to 127.0.0.1. So when the engine is started
by the desktop app or the VS Code extension (DEVVY_ENGINE_KEY set), every request must carry:

- the key, in the X-Devvy-Key header, which only the apps that started or found the engine know
  (it is in engine.json, readable only by the user), and
- a Host of 127.0.0.1 or localhost, so a DNS-rebinding page cannot pass as the engine's own origin.

GET /api/ (the health check) and CORS preflights need no key: they reveal nothing and do nothing.
Webhooks (POST /api/hooks/<id>/<token>) need no key either: each carries its own random 32-byte token,
checked by the route (scheduling/routes.py), so a script on this computer can start a schedule.
Local mock APIs (/api/studio/mock/<id>/..., studio/mock_routes.py) need no key either, so the user's
own programs and pages can call them: each mock's id is 20 random hex characters, they only answer
on 127.0.0.1 (the Host check still applies), and they return only what the user typed into the mock.
Without DEVVY_ENGINE_KEY (development, Docker, tests) the guard is off.

Remote runner (DEVVY_ENGINE_REMOTE=1, set by `devvy-engine --remote`, docs/workflows-scheduling.md):
the engine is reached over the network, so the Host check is off, but the key (DEVVY_RUNNER_TOKEN,
in X-Devvy-Key or Authorization: Bearer) is required on every request, the health check included.
Only CORS preflights and webhooks (with their own token) pass without it.
"""
from __future__ import annotations

import hmac
import json
import logging
import os
from typing import Optional

HEADER = b"x-devvy-key"
OPEN_PATHS = {"/api", "/api/"}
HOOKS_PREFIX = "/api/hooks/"
MOCK_PREFIX = "/api/studio/mock/"
LOCAL_HOSTS = {"127.0.0.1", "localhost", "[::1]"}


def enabled() -> bool:
    return bool(os.environ.get("DEVVY_ENGINE_KEY"))


def _is_hook(path: str) -> bool:
    """POST /api/hooks/<id>/<token> exactly: two plain segments, nothing else reachable this way."""
    if not path.startswith(HOOKS_PREFIX):
        return False
    parts = path[len(HOOKS_PREFIX):].split("/")
    return len(parts) == 2 and all(p and p not in (".", "..") and "\\" not in p for p in parts)


def _is_mock(path: str) -> bool:
    """/api/studio/mock/<20 hex>[/...]: a local mock being called (never the _manage routes)."""
    if not path.startswith(MOCK_PREFIX):
        return False
    mock_id = path[len(MOCK_PREFIX):].split("/", 1)[0]
    return len(mock_id) == 20 and all(c in "0123456789abcdef" for c in mock_id)


def remote() -> bool:
    return os.environ.get("DEVVY_ENGINE_REMOTE") == "1"


def _host_ok(raw: Optional[str]) -> bool:
    if not raw:
        return False
    host = raw.rsplit(":", 1)[0] if not raw.endswith("]") else raw
    return host.lower() in LOCAL_HOSTS


class EngineGuard:
    """ASGI middleware. Handles HTTP and WebSocket scopes."""

    def __init__(self, app, key: Optional[str] = None, remote_mode: Optional[bool] = None):
        self.app = app
        self.remote = remote() if remote_mode is None else remote_mode
        self.key = (key if key is not None else os.environ.get("DEVVY_ENGINE_KEY", "")).encode()
        # DEVVY_ENGINE_TRACE=1: log each accepted request too (paths only), for support.
        self.trace = os.environ.get("DEVVY_ENGINE_TRACE") == "1"

    async def __call__(self, scope, receive, send):
        if scope["type"] not in ("http", "websocket"):
            return await self.app(scope, receive, send)
        headers = {k.lower(): v for k, v in scope.get("headers", [])}
        host = headers.get(b"host", b"").decode("latin-1")
        if not self.remote and not _host_ok(host):
            return await self._refuse(scope, send, 421, "This engine only answers on 127.0.0.1.")
        path = scope.get("path", "")
        method = scope.get("method", "GET")
        if scope["type"] == "http" and (method == "OPTIONS" or (not self.remote and method in ("GET", "HEAD") and path in OPEN_PATHS)):
            return await self.app(scope, receive, send)
        if scope["type"] == "http" and method == "POST" and _is_hook(path):
            return await self.app(scope, receive, send)  # the route checks the webhook's own token
        if scope["type"] == "http" and not self.remote and _is_mock(path):
            return await self.app(scope, receive, send)  # a local mock: its random id is the secret
        given = headers.get(HEADER, b"")
        if not given and self.remote:
            auth = headers.get(b"authorization", b"")
            if auth[:7].lower() == b"bearer ":
                given = auth[7:].strip()
        if not given and scope["type"] == "websocket":
            # Browsers cannot set headers on a WebSocket: the key may come as ?key=.
            from urllib.parse import parse_qs
            given = (parse_qs(scope.get("query_string", b"").decode()).get("key") or [""])[0].encode()
        if not self.key or not hmac.compare_digest(given, self.key):
            return await self._refuse(scope, send, 401, "This request did not come from a Devvy app.")
        if self.trace:
            logging.getLogger("devvy.engine").warning("ok %s %s", scope.get("method", "WS"), scope.get("path", ""))
        return await self.app(scope, receive, send)

    async def _refuse(self, scope, send, status: int, detail: str):
        # In the engine's log, so "the app gets 401" can be told apart from "nothing arrived".
        logging.getLogger("devvy.engine").warning("refused %s %s: %s", scope.get("method", "WS"), scope.get("path", ""), detail)
        if scope["type"] == "websocket":
            await send({"type": "websocket.close", "code": 1008})
            return
        body = json.dumps({"detail": detail, "code": "engine_key_required" if status == 401 else "bad_host"}).encode()
        origin = next((v for k, v in scope.get("headers", []) if k.lower() == b"origin"), None)
        headers = [(b"content-type", b"application/json"), (b"content-length", str(len(body)).encode())]
        if origin:
            # Let the app read why it was refused; the body says nothing secret.
            headers += [(b"access-control-allow-origin", origin), (b"vary", b"Origin")]
        await send({"type": "http.response.start", "status": status, "headers": headers})
        await send({"type": "http.response.body", "body": body})
