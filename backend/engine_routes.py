"""The engine about itself (/api/engine/*): status, Stop, Restart and Free memory.

    GET  /api/engine/status       version, pid, owner, uptime, memory of the engine and of every
                                  process it started (by program), open mocks, WebSocket relays,
                                  gRPC streams, media jobs, open files and the temp folder's size
    POST /api/engine/free-memory  unload what is kept only to be quick next time (background
                                  removal models, finished media jobs past their time), collect
                                  garbage, and hand freed memory back to the system
    POST /api/engine/restart      exit with EXIT_RESTART, so the app that started the engine starts
                                  it again (desktop app: same port and key; VS Code: a new one)
    POST /api/engine/stop         exit (EXIT_STOPPED when the app that started it asks, so it does
                                  not start it again)

Who may do what. Every request needs the engine key or a pairing token (engine_guard.py); this
router is never mounted on the public server. The asking app says which it is in X-Devvy-App
(desktop, vscode, web): all key holders are Devvy apps on this computer, so this is about saying
the right thing, not about trust.
- Status and Free memory: any Devvy app, and websites the user paired with the engine.
- Restart: only the app that started the engine (it is the one that starts it again). Anyone else
  is told which app owns it.
- Stop: the app that started it, or anyone when no app watches the engine (started by hand, or its
  app has gone). Stopping an engine another app watches would only make that app start it again.
- Websites paired with the engine (pairing.py) can do neither.
"""
from __future__ import annotations

import asyncio
import os
import sys
import time
from typing import Callable, Optional

from fastapi import APIRouter, HTTPException, Request

import engine_runtime as rt

router = APIRouter(prefix="/engine", tags=["engine"])

# Exit codes the apps that start the engine understand (docs/engine.md).
EXIT_RESTART = 75
EXIT_STOPPED = 76

APPS = {"desktop": "the Devvy desktop app", "vscode": "VS Code (the Devvy extension)", "web": "the Devvy web app"}
WHERE = {"desktop": "Settings → Engine in the desktop app, or quit the desktop app",
         "vscode": "Settings → Engine in VS Code (or the command Devvy: Restart the engine), or close VS Code"}

# Set by engine.py: ends the engine with this exit code (after the answer has been sent).
_exit: Optional[Callable[[int], None]] = None
_last_request = time.monotonic()


def set_exit(fn: Optional[Callable[[int], None]]) -> None:
    global _exit
    _exit = fn


def touch() -> None:
    """A request arrived (ActivityMiddleware): the engine is not idle."""
    global _last_request
    _last_request = time.monotonic()


def idle_seconds() -> float:
    return time.monotonic() - _last_request


def owner() -> str:
    return os.environ.get("DEVVY_ENGINE_OWNER", "") or ("remote" if os.environ.get("DEVVY_ENGINE_REMOTE") == "1" else "manual")


def parent_pid() -> int:
    try:
        return int(os.environ.get("DEVVY_ENGINE_PARENT_PID") or 0)
    except ValueError:
        return 0


def watched() -> bool:
    """An app watches this engine: it started it, and is still running (it restarts it when it exits)."""
    if owner() not in ("desktop", "vscode"):
        return False
    pid = parent_pid()
    if pid <= 0:
        return False
    import engine
    return engine.pid_alive(pid)


def _asker(request: Request) -> str:
    v = (request.headers.get("x-devvy-app") or "").strip().lower()
    return v if v in APPS else (v[:20] or "unknown")


def _who(o: str) -> str:
    return APPS.get(o, "another program" if o not in ("manual", "remote") else "hand (devvy-engine)")


def _paired(request: Request) -> bool:
    return request.scope.get("devvy_auth") == "pair"


def counts() -> dict:
    """What is open in the engine now. A tool package that is not loaded counts as none."""
    out: dict = {"mocks": 0, "mocks_enabled": 0, "websockets": 0, "grpc_streams": 0, "media_jobs_running": 0,
                 "media_jobs": 0, "media_uploads": 0, "models_loaded": 0, "script_runs": 0,
                 "schedules_enabled": 0}
    mods = sys.modules
    try:
        m = mods.get("studio.mock_routes")
        if m:
            with m._lock:
                mocks = m._load()
            out["mocks"] = len(mocks)
            out["mocks_enabled"] = sum(1 for x in mocks.values() if x.get("enabled", True))
    except Exception:
        pass
    for name, key in (("studio.http_realtime", "websockets"), ("studio.http_grpc", "grpc_streams")):
        m = mods.get(name)
        if m is not None:
            out[key] = len(getattr(m, "_SESSIONS", {}))
    m = mods.get("studio.media_routes")
    if m is not None:
        with m._LOCK:
            jobs = list(m._JOBS.values())
            out["media_uploads"] = len(m._UPLOADS)
        out["media_jobs"] = len(jobs)
        out["media_jobs_running"] = sum(1 for j in jobs if j.state in ("queued", "running"))
    m = mods.get("studio.image_routes")
    if m is not None:
        out["models_loaded"] = len(getattr(m, "_sessions", {}))
    m = mods.get("scheduling.store")
    if m is not None:
        try:
            out["schedules_enabled"] = sum(1 for x in m.list_schedules() if x.get("enabled", True))
        except Exception:
            pass
    m = mods.get("studio.exec_routes")
    if m is not None:
        out["script_runs"] = getattr(m, "running_count", lambda: 0)()
    return out


def status() -> dict:
    table = rt.process_table()
    me = rt.own_rss(table)
    kids = [p for p in rt.descendants(os.getpid(), table) if p.get("state") != "Z"]
    children_rss = sum(p["rss"] for p in kids)
    import engine
    root = rt.temp_root()
    o = owner()
    return {
        "version": engine.version(),
        "pid": os.getpid(),
        "owner": o,
        "owner_label": _who(o),
        "parent_pid": parent_pid() or None,
        "watched": watched(),
        "remote": os.environ.get("DEVVY_ENGINE_REMOTE") == "1",
        "started": int(rt.STARTED),
        "uptime_s": int(time.time() - rt.STARTED),
        "idle_s": int(idle_seconds()),
        "platform": sys.platform,
        "memory": {"engine": me, "helpers": children_rss, "total": me + children_rss},
        "cpu": rt.cpu_percent(kids),
        "helpers": [{k: g[k] for k in ("name", "count", "rss")} for g in rt.group(kids)],
        "processes": [{"pid": p["pid"], "name": p["name"], "label": rt.helper_label(p["name"]), "rss": p["rss"]} for p in kids],
        "open": counts(),
        "open_files": rt.open_files(),
        "temp": {"path": str(root), **rt.dir_usage(root)},
        "can_restart": _exit is not None,
    }


@router.get("/status")
async def get_status() -> dict:
    return await asyncio.to_thread(status)


def free_memory() -> dict:
    """Unload what only makes the next run quicker. Nothing the user is still using is dropped."""
    before = rt.own_rss()
    freed = []
    m = sys.modules.get("studio.image_routes")
    if m is not None:
        n = m.unload_models()
        if n:
            freed.append(f"{n} background removal model{'s' if n != 1 else ''}")
    m = sys.modules.get("studio.media_routes")
    if m is not None:
        n = m.sweep()
        if n:
            freed.append(f"{n} expired media job{'s' if n != 1 else ''} and uploads")
    m = sys.modules.get("studio.http_grpc")
    if m is not None and getattr(m, "_compiled", None):
        m._compiled.clear()
        freed.append("compiled .proto files")
    rt.trim_memory()
    after = rt.own_rss()
    return {"freed": freed, "before": before, "after": after}


@router.post("/free-memory")
async def post_free_memory() -> dict:
    return await asyncio.to_thread(free_memory)


def _end(code: int) -> None:
    fn = _exit
    if fn is None:
        return
    # After the answer has gone out.
    asyncio.get_running_loop().call_later(0.3, fn, code)


@router.post("/restart")
async def restart(request: Request) -> dict:
    if _paired(request):
        raise HTTPException(403, "A connected website cannot restart the engine. Restart it from the desktop app or VS Code (Settings → Engine).")
    o, asker = owner(), _asker(request)
    if o == "remote":
        raise HTTPException(409, {"code": "remote", "detail": "This is a remote runner. Restart it on the server it runs on (for example: docker restart)."})
    if _exit is None:
        raise HTTPException(409, {"code": "not_engine", "detail": "This backend was not started as a Devvy engine, so it cannot restart itself. Restart it where it runs."})
    if not watched():
        raise HTTPException(409, {"code": "not_watched", "owner": o, "detail": (
            "No app watches this engine (it was started by hand or its app has closed), so nothing would start it again. "
            "Stop it, and it starts again the next time a tool needs it.")})
    if asker != o:
        raise HTTPException(409, {"code": "engine_owned", "owner": o, "detail": (
            f"This engine was started by {_who(o)}. Restart it from there: {WHERE.get(o, 'the app that started it')}.")})
    _end(EXIT_RESTART)
    return {"restarting": True, "owner": o}


@router.post("/stop")
async def stop(request: Request) -> dict:
    if _paired(request):
        raise HTTPException(403, "A connected website cannot stop the engine. Stop it from the desktop app or VS Code (Settings → Engine).")
    o, asker = owner(), _asker(request)
    if o == "remote":
        raise HTTPException(409, {"code": "remote", "detail": "This is a remote runner. Stop it on the server it runs on."})
    if _exit is None:
        raise HTTPException(409, {"code": "not_engine", "detail": "This backend was not started as a Devvy engine. Stop it where it runs."})
    if watched() and asker != o:
        raise HTTPException(409, {"code": "engine_owned", "owner": o, "detail": (
            f"This engine was started by {_who(o)}, which would start it again. Stop it from there: {WHERE.get(o, 'the app that started it')}.")})
    _end(EXIT_STOPPED if watched() else 0)
    return {"stopping": True, "owner": o}


# After this many seconds without a request (DEVVY_IDLE_RELEASE_S), the engine lets go of what it
# keeps only to be quick next time (free_memory), once per idle spell.
IDLE_RELEASE_S = float(os.environ.get("DEVVY_IDLE_RELEASE_S") or 300)
_released_at: Optional[float] = None  # the _last_request value at the last release


def release_if_idle() -> bool:
    """free_memory() once the engine has been idle for IDLE_RELEASE_S. True when it ran."""
    global _released_at
    if idle_seconds() < IDLE_RELEASE_S or _released_at == _last_request:
        return False
    _released_at = _last_request
    try:
        free_memory()
    except Exception:
        pass
    return True


def start_idle_janitor() -> None:
    """A thread that wakes once a minute (no busy polling) to release memory when idle (engine.py)."""
    import threading

    def loop():
        while True:
            time.sleep(min(60.0, max(1.0, IDLE_RELEASE_S / 2)))
            release_if_idle()

    threading.Thread(target=loop, name="devvy-idle-janitor", daemon=True).start()


# Requests the apps send on their own to watch the engine (health checks, this status, the licence
# shown in the status bar, pairing discovery, the editor's long poll for AI tool requests, ai_host.py):
# they do not count as someone using it. AI tool calls themselves (/mcp) do.
QUIET_PATHS = ("/api/", "/api", "/api/license/status")
QUIET_PREFIXES = ("/api/engine/status", "/api/pair/", "/api/ai/host/")


def quiet(path: str) -> bool:
    return path in QUIET_PATHS or path.startswith(QUIET_PREFIXES)


class ActivityMiddleware:
    """Notes the time of every request, so idle clean-up (studio.image_routes) knows when to run."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] not in ("http", "websocket") or quiet(scope.get("path", "")):
            return await self.app(scope, receive, send)
        touch()
        try:
            return await self.app(scope, receive, send)
        finally:
            # And when it ends: a long request (an AI tool call, a conversion) is use until its last moment.
            touch()
