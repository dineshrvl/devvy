"""
The way back from the engine to the editor, for Devvy's AI tools (mcp_server.py, ai_author.py).

An AI tool runs in the engine, but some of what it changes or shows belongs to the Devvy extension
in VS Code: the open tool tabs, the Collections and API Collections views, the app's saved state
(variables, My tools) and workflows, which the extension keeps and passes on to every open Devvy view.
Writing those files from the engine would go behind the open views' backs, and they would write
their own copy over it. So the engine asks the extension to do it, and the extension does it through
the same code its own views use.

The extension long-polls the engine with the engine key (the simplest channel that needs no new port,
no listener in the extension and nothing for VS Code to register):

    POST /api/ai/host/poll    {client, focused}  ->  {jobs: [{id, action, params}]} within ~20 s
    POST /api/ai/host/reply   {client, id, ok, result | error}

- Same key as every engine route (engine_guard.py), and like /mcp only on the local engine.
- Refused with any Origin header: web pages, the Devvy views in VS Code (vscode-webview:) and paired
  websites cannot take or answer jobs; only a program such as the extension host can.
- A job goes to the VS Code window that was focused last (else the one heard from last) and has
  ACTIONS' names only; the extension checks each action and its arguments again.
- No editor (the desktop app alone, or an editor without VS Code open): `connected()` is false and
  the AI tools say so, or use the engine's own stores where the engine owns the data.

Thread-safe on purpose (a lock and a condition, waits in worker threads): the routes and the tools
may run on different event loops (tests) and long polls must not block the engine's loop.
"""
from __future__ import annotations

import asyncio
import re
import secrets
import threading
import time
from typing import Any, Dict, List, Optional

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

POLL_WAIT_S = 20.0          # how long a poll is held open when there is nothing to do
ALIVE_S = POLL_WAIT_S + 25  # a client not heard from for this long is gone
CALL_TIMEOUT_S = 30.0
MAX_REPLY = 25 * 1024 * 1024
CLIENT_ID = re.compile(r"^[A-Za-z0-9_-]{8,64}$")

# What the engine may ask the extension (extension/src/aiHost.ts answers these).
ACTIONS = ("records.list", "records.get", "records.put", "ui.openTool", "ui.openSaved", "ui.show", "status")

_lock = threading.Lock()
_cv = threading.Condition(_lock)
_clients: Dict[str, Dict[str, Any]] = {}
_replies: Dict[str, Dict[str, Any]] = {}
_waiting: Dict[str, str] = {}  # job id -> client


class HostUnavailable(Exception):
    """No VS Code window with the Devvy extension is connected, or it did not answer."""


def _alive(now: float) -> List[Dict[str, Any]]:
    return [c for c in _clients.values() if now - c["seen"] < ALIVE_S]


def connected() -> bool:
    with _lock:
        return bool(_alive(time.time()))


def clients() -> List[Dict[str, Any]]:
    """For the status tool: how many windows, and their editor names."""
    with _lock:
        now = time.time()
        return [{"editor": c.get("editor"), "focused": c["focused"], "last_seen_s": round(now - c["seen"], 1)} for c in _alive(now)]


def _pick(now: float) -> Optional[Dict[str, Any]]:
    live = _alive(now)
    if not live:
        return None
    return max(live, key=lambda c: (c["focused_at"], c["seen"]))


def _call_blocking(action: str, params: Dict[str, Any], timeout: float) -> Any:
    if action not in ACTIONS:
        raise ValueError(action)
    job_id = secrets.token_hex(8)
    deadline = time.time() + timeout
    with _cv:
        client = _pick(time.time())
        if not client:
            raise HostUnavailable("VS Code with the Devvy extension is not open (or not connected to this engine).")
        client["queue"].append({"id": job_id, "action": action, "params": params})
        _waiting[job_id] = client["id"]
        _cv.notify_all()
        while job_id not in _replies:
            left = deadline - time.time()
            if left <= 0:
                _waiting.pop(job_id, None)
                client["queue"][:] = [j for j in client["queue"] if j["id"] != job_id]
                raise HostUnavailable("VS Code did not answer in time.")
            _cv.wait(min(left, 1.0))
        _waiting.pop(job_id, None)
        reply = _replies.pop(job_id)
    if not reply.get("ok"):
        raise RuntimeError(str(reply.get("error") or "VS Code could not do it.")[:2000])
    return reply.get("result")


async def call(action: str, params: Optional[Dict[str, Any]] = None, timeout: float = CALL_TIMEOUT_S) -> Any:
    """Ask the editor to do `action`; its result, or HostUnavailable / RuntimeError(its message)."""
    return await asyncio.to_thread(_call_blocking, action, dict(params or {}), timeout)


def _poll_blocking(client_id: str, focused: bool, editor: str, wait: float) -> List[Dict[str, Any]]:
    deadline = time.time() + wait
    with _cv:
        now = time.time()
        c = _clients.get(client_id)
        if not c:
            c = _clients[client_id] = {"id": client_id, "queue": [], "seen": now, "focused": False, "focused_at": 0.0, "poll": 0}
            # Clients gone for a long time are forgotten.
            for k in [k for k, v in _clients.items() if now - v["seen"] > 3600]:
                _clients.pop(k, None)
        c.update(seen=now, focused=focused, editor=editor[:60])
        if focused:
            c["focused_at"] = now
        # A newer poll from the same window replaces this one: the window gave up on it (it aborts its
        # poll when the engine or its settings change), so jobs handed to it would be lost.
        c["poll"] += 1
        mine = c["poll"]
        _cv.notify_all()
        while not c["queue"] and c["poll"] == mine:
            left = deadline - time.time()
            if left <= 0:
                break
            _cv.wait(min(left, 1.0))
            c["seen"] = time.time()
        if c["poll"] != mine:
            return []
        jobs, c["queue"][:] = list(c["queue"]), []
        c["seen"] = time.time()
        return jobs


def _reply(client_id: str, job_id: str, ok: bool, result: Any, error: Any) -> bool:
    with _cv:
        if _waiting.get(job_id) != client_id:
            return False
        _replies[job_id] = {"ok": ok, "result": result, "error": error}
        _cv.notify_all()
        return True


def _refused(request: Request) -> Optional[JSONResponse]:
    if request.headers.get("origin") is not None:
        return JSONResponse({"detail": "Only the Devvy extension can take requests from AI tools."}, status_code=403)
    if request.scope.get("devvy_auth") == "pair":
        return JSONResponse({"detail": "Connected websites cannot take requests from AI tools."}, status_code=403)
    return None


async def _read_json(request: Request, limit: int) -> Any:
    body = b""
    async for chunk in request.stream():
        body += chunk
        if len(body) > limit:
            raise ValueError("too large")
    import json
    return json.loads(body or b"{}")


async def _poll_route(request: Request):
    bad = _refused(request)
    if bad:
        return bad
    try:
        b = await _read_json(request, 64 * 1024)
    except ValueError:
        return JSONResponse({"detail": "Bad request."}, status_code=400)
    cid = b.get("client") if isinstance(b, dict) else None
    if not isinstance(cid, str) or not CLIENT_ID.match(cid):
        return JSONResponse({"detail": "A client id is needed."}, status_code=400)
    wait = b.get("wait", POLL_WAIT_S)
    wait = max(0.0, min(float(wait) if isinstance(wait, (int, float)) and not isinstance(wait, bool) else POLL_WAIT_S, POLL_WAIT_S))
    editor = b.get("editor") if isinstance(b.get("editor"), str) else ""
    jobs = await asyncio.to_thread(_poll_blocking, cid, b.get("focused") is True, editor, wait)
    return {"jobs": jobs}


async def _reply_route(request: Request):
    bad = _refused(request)
    if bad:
        return bad
    try:
        b = await _read_json(request, MAX_REPLY)
    except ValueError:
        return JSONResponse({"detail": "Bad or too large reply."}, status_code=400)
    if not isinstance(b, dict) or not isinstance(b.get("client"), str) or not isinstance(b.get("id"), str):
        return JSONResponse({"detail": "Bad reply."}, status_code=400)
    if not _reply(b["client"], b["id"], b.get("ok") is True, b.get("result"), b.get("error")):
        return JSONResponse({"detail": "No such job."}, status_code=404)
    return {"ok": True}


def install(app: FastAPI) -> None:
    app.add_api_route("/api/ai/host/poll", _poll_route, methods=["POST"], include_in_schema=False)
    app.add_api_route("/api/ai/host/reply", _reply_route, methods=["POST"], include_in_schema=False)


def reset_for_tests() -> None:
    with _cv:
        _clients.clear()
        _replies.clear()
        _waiting.clear()
        _cv.notify_all()
