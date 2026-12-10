"""Onboarded tools run for a signed-in person on the company server (toolhost_routes.py calls these).

- Who: the person's roles must allow the tool (roles.py `tools`, and the manifest's `access.roles`).
- Limits: at most DEVVY_COMPANY_MAX_RUNS_PER_USER runs of theirs at once and DEVVY_COMPANY_MAX_RUNS
  for everyone (429 beyond), DEVVY_COMPANY_RUNS_PER_MINUTE per person, and the tool's own time and
  memory limits lowered to DEVVY_COMPANY_MAX_TIMEOUT_S and DEVVY_COMPANY_MAX_MEMORY_MB.
- Isolation: a command runs in a fresh folder of its own (inputs, outputs, HOME, TMPDIR), removed
  afterwards; nothing of one run is visible to another. A tool's local service or container is shared
  (started once per tool), so it gets only organisation secrets at start; each person's own secrets
  reach it only as the request headers the manifest declares.
- Secrets: for each secret the manifest declares, by its variable name: the value the app sent from the
  person's own variables, else theirs kept on the server, else the organisation's. Values are never
  sent back to anyone.
- Audit: who ran which tool, when, how long, and whether it worked. Never inputs, outputs or secrets.
"""
from __future__ import annotations

import threading
import time
from typing import Any, Dict, Optional

from fastapi import HTTPException

from . import server
from .routes import secret_values

_lock = threading.Lock()
_running: Dict[str, int] = {}
_total = 0


class _Slot:
    def __init__(self, uid: str):
        self.uid = uid

    def __enter__(self):
        global _total
        cfg = server().cfg
        with _lock:
            if _running.get(self.uid, 0) >= cfg.max_runs_per_user:
                raise HTTPException(429, {"message": f"You already have {cfg.max_runs_per_user} tool run(s) going on the company server. Wait for one to finish.", "code": "busy"})
            if _total >= cfg.max_runs:
                raise HTTPException(429, {"message": "The company server is busy. Try again in a moment.", "code": "busy"})
            _running[self.uid] = _running.get(self.uid, 0) + 1
            _total += 1
        return self

    def __exit__(self, *exc):
        global _total
        with _lock:
            _running[self.uid] -= 1
            if not _running[self.uid]:
                del _running[self.uid]
            _total -= 1


def slot(uid: str) -> _Slot:
    return _Slot(uid)


def manifest_roles(m: Dict[str, Any]) -> Optional[list]:
    a = m.get("access")
    return a.get("roles") if isinstance(a, dict) and isinstance(a.get("roles"), list) else None


def check_tool(user: Dict[str, Any], tool_id: str, m: Dict[str, Any]) -> None:
    if not user["access"].may_use_tool(tool_id, manifest_roles(m)):
        raise HTTPException(403, {"message": "Your role does not include this tool. Ask an administrator.", "code": "forbidden"})


def resolve_secrets(user: Dict[str, Any], m: Dict[str, Any], sent: Dict[str, str]):
    """(values for the run, values a shared service may start with), both by the manifest's secret name."""
    declared = m["backend"].get("secrets") or []
    names = {s.get("variable") or s["name"] for s in declared}
    stored = secret_values(user["id"], names)
    run: Dict[str, str] = {}
    service: Dict[str, str] = {}
    for s in declared:
        var = s.get("variable") or s["name"]
        v = sent.get(s["name"])
        if v is None:
            v = stored["user"].get(var)
        if v is None:
            v = stored["org"].get(var)
        if v is not None:
            run[s["name"]] = v
        if var in stored["org"]:
            service[s["name"]] = stored["org"][var]
    return run, service


def run(user: Dict[str, Any], tool_id: str, req: Dict[str, Any], sent_secrets: Dict[str, str], ip: str = "") -> Dict[str, Any]:
    """Runs in a worker thread (the route uses run_in_threadpool)."""
    from studio import toolhost
    srv = server()
    m, _, _ = toolhost.load(tool_id)
    check_tool(user, tool_id, m)
    wait = srv.run_hits.hit(user["id"])
    if wait is not None:
        raise HTTPException(429, {"message": f"Too many runs in the last minute. Try again in {wait} s.", "code": "rate"})
    secrets_, service = resolve_secrets(user, m, sent_secrets)
    caps = {"timeoutSeconds": srv.cfg.max_timeout_s, "memoryMB": srv.cfg.max_memory_mb}
    t0 = time.monotonic()
    status = "error"
    try:
        with slot(user["id"]):
            reply = toolhost.run_tool(tool_id, req, secrets_, caps=caps, service_secrets=service)
        status = "error" if isinstance(reply, dict) and reply.get("error") else "ok"
        return reply
    except toolhost.ToolError as e:
        status = e.code or "refused"
        raise
    except HTTPException as e:
        status = "busy" if e.status_code == 429 else "refused"
        raise
    finally:
        srv.db.audit("run", user, target=tool_id, status=status, duration_ms=int((time.monotonic() - t0) * 1000), ip=ip)
