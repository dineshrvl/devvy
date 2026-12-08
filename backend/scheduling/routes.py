"""/api/cron/*: schedules (Cron Manager jobs and workflow schedules), and /api/hooks/* (webhooks).

Compatible with the Cron Manager's original API (create, list, get, put, delete, toggle with
{name, expression, command, enabled, description}); a schedule now also has:

    kind             command | workflow (workflow when `workflow` is given)
    trigger          cron | interval | webhook
    intervalMinutes  for interval
    timezone         IANA name for cron (default UTC)
    workflow         the workflow JSON to run (workflows live in the app, so it is sent with the schedule)
    workflows        sub-workflows it calls, by id
    workflowId       the app's id for the workflow, to find its schedules again
    inputs           values for the workflow's input steps
    vars             non-secret variables [{key, value}] (secrets come from DEVVY_SECRET_<NAME>)
    graceMinutes     how late a missed run may still run when the engine starts (0 = skip)
    timeoutMinutes   stop a run after this long (default 30)
    nextRun, lastRun, lastStatus, webhookUrl (path), and history via /runs

Running anything (Run now, the scheduler, webhooks) happens only where `scheduler.executes()`:
the local engine with its key, or a remote runner with its token.
"""
from __future__ import annotations

import hmac
import json
import secrets
import uuid
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from . import execute, scheduler, store, timing

router = APIRouter()
hooks_router = APIRouter()

MAX_WORKFLOW_BYTES = 2_000_000
MAX_HOOK_BODY = 1_000_000

NOT_HERE = "Schedules run in the desktop app (or on a remote runner). This backend only keeps their definitions."


class ScheduleBody(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    expression: str = Field(default="", max_length=200)
    command: str = Field(default="", max_length=20_000)
    enabled: bool = True
    description: Optional[str] = Field(default=None, max_length=2000)
    kind: Optional[str] = None
    trigger: str = "cron"
    intervalMinutes: Optional[int] = None
    timezone: Optional[str] = Field(default=None, max_length=64)
    workflowId: Optional[str] = Field(default=None, max_length=200)
    workflowName: Optional[str] = Field(default=None, max_length=200)
    workflow: Optional[Dict[str, Any]] = None
    workflows: Optional[List[Dict[str, Any]]] = None
    inputs: Optional[Dict[str, Any]] = None
    vars: Optional[List[Dict[str, Any]]] = None
    graceMinutes: Optional[int] = Field(default=None, ge=0, le=60 * 24 * 7)
    timeoutMinutes: Optional[int] = Field(default=None, ge=1, le=24 * 60)


class PreviewBody(BaseModel):
    trigger: str = "cron"
    expression: str = ""
    intervalMinutes: Optional[int] = None
    timezone: Optional[str] = None
    count: int = Field(default=5, ge=1, le=50)


def _public(s: Dict[str, Any]) -> Dict[str, Any]:
    out = dict(s)
    out["running"] = s["id"] in scheduler.instance().running
    if (s.get("trigger") or "cron") == "webhook" and s.get("webhookToken"):
        out["webhookUrl"] = f"/api/hooks/{s['id']}/{s['webhookToken']}"
    out.pop("webhookToken", None)
    return out


def _clean(body: ScheduleBody) -> Dict[str, Any]:
    d = body.model_dump()
    kind = d.get("kind") or ("workflow" if d.get("workflow") is not None else "command")
    if kind not in ("command", "workflow"):
        raise HTTPException(400, "kind must be command or workflow.")
    d["kind"] = kind
    d["name"] = d["name"].strip()
    d["expression"] = " ".join((d.get("expression") or "").split())
    err = timing.validate(d["trigger"], d["expression"], d.get("intervalMinutes"), d.get("timezone"))
    if err:
        raise HTTPException(400, err)
    if kind == "command":
        if not d["command"].strip():
            raise HTTPException(400, "Enter the command to run.")
        for k in ("workflow", "workflows", "inputs", "vars"):
            d.pop(k, None)
    else:
        wf = d.get("workflow")
        if not isinstance(wf, dict) or not isinstance(wf.get("steps"), list):
            raise HTTPException(400, "Send the workflow to run (its JSON, with steps and edges).")
        if len(json.dumps(wf)) + len(json.dumps(d.get("workflows") or [])) > MAX_WORKFLOW_BYTES:
            raise HTTPException(413, "This workflow is too large to schedule (2 MB at most).")
        d["vars"] = [{"key": str(v.get("key")), "value": str(v.get("value", ""))}
                     for v in (d.get("vars") or []) if isinstance(v, dict) and v.get("key") and not v.get("secret")]
        d["workflowName"] = d.get("workflowName") or wf.get("name")
    return d


def _pro_or_402(d: Dict[str, Any]) -> Optional[JSONResponse]:
    """Saving an enabled schedule needs Pro: the same rule the scheduler applies when it runs (scheduler.needs_pro)."""
    if scheduler.needs_pro(d) and not scheduler.has_pro():
        what = "Scheduled workflows" if d.get("kind") == "workflow" else "Scheduled runs"
        return JSONResponse(status_code=402, content={
            "detail": f"{what} are part of Devvy Studio Pro. Activate a licence in Settings. "
                      "Running by hand (Run now) stays free, and a schedule can be saved switched off.",
            "code": "pro_required", "plan": "pro", "feature": "batch"})
    return None


def _now_iso() -> str:
    return timing.iso(scheduler.now_utc()) or ""


def _get(sid: str) -> Dict[str, Any]:
    s = store.get_schedule(sid)
    if not s:
        raise HTTPException(404, "Cron job not found")
    return s


@router.get("/cron/status")
async def cron_status():
    """What this backend can do with schedules: run them, with which Node and runner."""
    runs = scheduler.executes()
    node = execute.find_node() if runs else None
    runner = execute.find_runner() if runs else None
    schedules = store.list_schedules()
    return {
        "executes": runs,
        "scheduler": runs and scheduler.instance().started,
        "remote": scheduler.remote_mode(),
        "pro": scheduler.has_pro(),
        "node": node,
        "runner": str(runner) if runner else None,
        "workflows": bool(runs and node and node.get("ok") and runner),
        "enabled": sum(1 for s in schedules if s.get("enabled", True)),
        "total": len(schedules),
        "message": None if runs else NOT_HERE,
    }


@router.post("/cron/preview")
async def cron_preview(body: PreviewBody):
    err = timing.validate(body.trigger, body.expression, body.intervalMinutes, body.timezone)
    if err:
        raise HTTPException(400, err)
    runs = timing.next_runs(body.trigger, scheduler.now_utc(), body.count, expression=body.expression,
                            interval_minutes=body.intervalMinutes, tz=body.timezone)
    return {"runs": [timing.iso(r) for r in runs]}


@router.post("/cron/create")
async def create_cron_job(body: ScheduleBody):
    d = _clean(body)
    refused = _pro_or_402(d)
    if refused:
        return refused
    now = _now_iso()
    s = {**d, "id": str(uuid.uuid4()), "createdAt": now, "updatedAt": now, "lastRun": None, "lastStatus": None,
         "webhookToken": secrets.token_urlsafe(32) if d["trigger"] == "webhook" else None}
    s["nextRun"] = timing.iso(scheduler.compute_next(s, scheduler.now_utc()))
    store.put_schedule(s)
    return _public(s)


@router.get("/cron/list")
async def list_cron_jobs(workflowId: Optional[str] = None):
    jobs = [_public(s) for s in store.list_schedules() if not workflowId or s.get("workflowId") == workflowId]
    return {"jobs": jobs}


@router.get("/cron/{job_id}")
async def get_cron_job(job_id: str):
    return _public(_get(job_id))


@router.put("/cron/{job_id}")
async def update_cron_job(job_id: str, body: ScheduleBody):
    old = _get(job_id)
    d = _clean(body)
    refused = _pro_or_402(d)
    if refused:
        return refused
    token = old.get("webhookToken")
    if d["trigger"] == "webhook" and not token:
        token = secrets.token_urlsafe(32)
    s = {**old, **d, "id": job_id, "updatedAt": _now_iso(), "webhookToken": token}
    s["nextRun"] = timing.iso(scheduler.compute_next(s, scheduler.now_utc()))
    store.put_schedule(s)
    return _public(s)


@router.delete("/cron/{job_id}")
async def delete_cron_job(job_id: str):
    _get(job_id)
    task = scheduler.instance().running.get(job_id)
    if task:
        task.cancel()
    store.delete_schedule(job_id)
    return {"message": "Cron job deleted"}


@router.patch("/cron/{job_id}/toggle")
async def toggle_cron_job(job_id: str):
    s = _get(job_id)
    enabled = not s.get("enabled", True)
    if enabled:
        refused = _pro_or_402({**s, "enabled": True, "kind": s.get("kind") or "command", "trigger": s.get("trigger") or "cron"})
        if refused:
            return refused
    s = {**s, "enabled": enabled, "updatedAt": _now_iso()}
    s["nextRun"] = timing.iso(scheduler.compute_next(s, scheduler.now_utc()))
    store.put_schedule(s)
    return _public(s)


@router.post("/cron/{job_id}/webhook/rotate")
async def rotate_webhook(job_id: str):
    s = _get(job_id)
    if (s.get("trigger") or "cron") != "webhook":
        raise HTTPException(400, "This schedule is not started by a webhook.")
    s = store.patch_schedule(job_id, webhookToken=secrets.token_urlsafe(32)) or s
    return _public(s)


@router.post("/cron/{job_id}/run")
async def run_now(job_id: str, request: Request):
    """Run once now. Free: running by hand is not a scheduled run."""
    s = _get(job_id)
    if not scheduler.executes():
        raise HTTPException(409, NOT_HERE)
    inputs = None
    try:
        raw = await request.body()
        if raw:
            body = json.loads(raw)
            inputs = body.get("inputs") if isinstance(body, dict) and isinstance(body.get("inputs"), dict) else None
    except ValueError:
        raise HTTPException(400, "The body must be JSON.")
    run = scheduler.instance().start_run(s, "manual", inputs)
    return run


@router.get("/cron/{job_id}/runs")
async def list_runs(job_id: str):
    _get(job_id)
    return {"runs": store.list_runs(job_id)}


@router.get("/cron/{job_id}/runs/{run_id}")
async def get_run(job_id: str, run_id: str):
    run = store.get_run(job_id, run_id)
    if not run:
        raise HTTPException(404, "Run not found")
    return run


# ---- webhooks: POST /api/hooks/<id>/<token> ----

@hooks_router.post("/hooks/{job_id}/{token}")
async def webhook(job_id: str, token: str, request: Request):
    """Start a webhook schedule. The random token in the URL is the only credential, so anything that
    does not match answers the same 404."""
    s = store.get_schedule(job_id) if scheduler.executes() else None
    expected = (s or {}).get("webhookToken") or ""
    if not s or (s.get("trigger") or "cron") != "webhook" or not expected or not hmac.compare_digest(token.encode(), expected.encode()):
        raise HTTPException(404, "Not found")
    if not s.get("enabled", True):
        raise HTTPException(409, "This schedule is turned off.")
    raw = await request.body()
    if len(raw) > MAX_HOOK_BODY:
        raise HTTPException(413, "The body is too large (1 MB at most).")
    inputs: Optional[Dict[str, Any]] = None
    if raw:
        try:
            body = json.loads(raw)
        except ValueError:
            body = raw.decode("utf-8", "replace")
        # A JSON object fills workflow inputs by name; anything else goes to an input called "body".
        inputs = body if isinstance(body, dict) else {"body": body}
    run = scheduler.instance().start_run(s, "webhook", inputs)
    status = 402 if run["status"] == "skipped" and run.get("error") == scheduler.PRO_NEEDED else 202
    return JSONResponse(status_code=status, content={"runId": run["id"], "status": run["status"], "error": run.get("error")})
