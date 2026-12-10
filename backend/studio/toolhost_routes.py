"""Onboarded tools on this computer (studio/toolhost.py): add, trust, run, test.

    GET    /api/studio/toolhost/info                 {docker, podman, git, platform}
    POST   /api/studio/toolhost/runtimes             {requirements: ["java>=17"]} -> {runtimes: [...]}
    POST   /api/studio/toolhost/install              {source: {kind: folder, path, dev} | {kind: git, url, ref}
                                                      | {kind: zip, base64, sha256?, catalog?} | {kind: manifest, manifest}}
    GET    /api/studio/toolhost/tools                -> {tools: [...]}
    GET    /api/studio/toolhost/tools/{id}           -> the tool, its fingerprint and whether it is trusted
    DELETE /api/studio/toolhost/tools/{id}
    GET    /api/studio/toolhost/tools/{id}/bundle    the web app's files and client-side script (base64)
    POST   /api/studio/toolhost/tools/{id}/trust     {fingerprint} (what the person saw) / DELETE to withdraw
    POST   /api/studio/toolhost/tools/{id}/run       {inputs, options, files: {id: [{name, base64}]}, secrets: {NAME: value}, items?}
    POST   /api/studio/toolhost/tools/{id}/test      {secrets} -> {checks: [...]}  (the live test panel)
    POST   /api/studio/toolhost/tools/{id}/stop      stop its service or container
    GET    /api/studio/toolhost/services             what runs now

Local engine only: refused in public mode and on a remote runner, and refused to paired websites
(only the apps that hold the engine key may add or run programs). `secrets` carries the values of
the secret variables the manifest declares, resolved by the app; others are dropped here.

Company server (DEVVY_COMPANY_SERVER=1, company/): every route needs a signed-in person. Adding,
trusting, removing, testing and stopping tools, and the runtime and service views, are for
administrators; anyone may list, open and run the tools their roles allow (company/runs.py: per-user
limits, isolated runs, server-side secrets, audit log).
"""
from __future__ import annotations

import base64
import binascii
import os
import shutil
import sys
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

import company
from . import toolhost
from .exec_routes import refuse_public

router = APIRouter(prefix="/toolhost", tags=["studio-toolhost"])


def _guard(request: Request, admin: bool = False) -> Optional[Dict[str, Any]]:
    """The signed-in person on a company server (None on the local engine)."""
    refuse_public()
    if company.active():
        return company.user_of(request, admin=admin)
    if os.environ.get("DEVVY_ENGINE_REMOTE") == "1":
        raise HTTPException(404, "Not found")
    if request.scope.get("devvy_auth") == "pair":
        raise HTTPException(403, "Connected websites cannot add or run tools on this computer. Use the desktop app or VS Code.")


async def _call(fn, *a, **kw):
    try:
        return await run_in_threadpool(fn, *a, **kw)
    except toolhost.ToolError as e:
        raise HTTPException(e.status, {"message": str(e), "code": e.code} if e.code else str(e))


class Runtimes(BaseModel):
    requirements: List[str] = Field(default_factory=list, max_length=20)


class Install(BaseModel):
    source: Dict[str, Any]


class Trust(BaseModel):
    fingerprint: str = Field(..., max_length=128)


class Run(BaseModel):
    inputs: Dict[str, Any] = Field(default_factory=dict)
    options: Dict[str, Any] = Field(default_factory=dict)
    files: Dict[str, Any] = Field(default_factory=dict)
    secrets: Dict[str, str] = Field(default_factory=dict)
    items: Optional[List[Dict[str, Any]]] = Field(default=None, max_length=10000)


class Test(BaseModel):
    secrets: Dict[str, str] = Field(default_factory=dict)


@router.get("/info")
async def info(request: Request):
    _guard(request, admin=True)
    return {"docker": shutil.which("docker") is not None, "podman": shutil.which("podman") is not None,
            "git": shutil.which("git") is not None, "platform": sys.platform}


@router.post("/runtimes")
async def runtimes(body: Runtimes, request: Request):
    _guard(request, admin=True)
    return {"runtimes": await _call(toolhost.check_runtimes, body.requirements)}


@router.post("/install")
async def install(body: Install, request: Request):
    _guard(request, admin=True)
    s = body.source
    kind = s.get("kind")
    if kind == "folder":
        tool = await _call(toolhost.install_folder, str(s.get("path") or ""), s.get("dev", True) is not False)
    elif kind == "git":
        tool = await _call(toolhost.install_git, str(s.get("url") or ""), str(s.get("ref") or ""))
    elif kind == "zip":
        try:
            data = base64.b64decode(str(s.get("base64") or ""), validate=True)
        except (binascii.Error, ValueError):
            raise HTTPException(400, "The package is not valid base64.")
        src = {"kind": "catalog" if s.get("catalog") else "zip", "ref": str(s.get("catalog") or s.get("name") or "")}
        tool = await _call(toolhost.install_zip, data, s.get("sha256") or None, src)
    elif kind == "manifest":
        tool = await _call(toolhost.install_manifest, s.get("manifest"))
    else:
        raise HTTPException(400, "source.kind must be folder, git, zip or manifest.")
    tool["runtimes"] = await _call(toolhost.check_runtimes, (tool.get("manifest") or {}).get("runtimes") or [])
    return {"tool": tool}


@router.get("/tools")
async def tools(request: Request):
    user = _guard(request)
    found = await _call(toolhost.list_tools)
    if user:
        from company.runs import manifest_roles
        found = [t for t in found if user["access"].may_use_tool(t.get("id", ""), manifest_roles(t.get("manifest") or {}))]
    return {"tools": found}


def _may_see(user: Optional[Dict[str, Any]], tool_id: str) -> None:
    if user:
        from company.runs import check_tool
        m, _, _ = toolhost.load(tool_id)
        check_tool(user, tool_id, m)


@router.get("/tools/{tool_id}")
async def tool(tool_id: str, request: Request):
    await _call(_may_see, _guard(request), tool_id)
    t = await _call(toolhost.describe, tool_id)
    t["runtimes"] = await _call(toolhost.check_runtimes, (t.get("manifest") or {}).get("runtimes") or [])
    return t


@router.delete("/tools/{tool_id}")
async def delete(tool_id: str, request: Request):
    _guard(request, admin=True)
    await _call(toolhost.remove, tool_id)
    return {"ok": True}


@router.get("/tools/{tool_id}/bundle")
async def bundle(tool_id: str, request: Request):
    await _call(_may_see, _guard(request), tool_id)
    return await _call(toolhost.bundle, tool_id)


@router.post("/tools/{tool_id}/trust")
async def trust(tool_id: str, body: Trust, request: Request):
    _guard(request, admin=True)
    return await _call(toolhost.trust, tool_id, body.fingerprint)


@router.delete("/tools/{tool_id}/trust")
async def untrust(tool_id: str, request: Request):
    _guard(request, admin=True)
    await _call(toolhost.untrust, tool_id)
    return {"ok": True}


@router.post("/tools/{tool_id}/run")
async def run(tool_id: str, body: Run, request: Request):
    user = _guard(request)
    req: Dict[str, Any] = {"inputs": body.inputs, "options": body.options, "files": body.files}
    if body.items is not None:
        req["items"] = body.items
    if user:
        from company import runs
        try:
            return await _call(runs.run, user, tool_id, req, body.secrets, company.server().ip(request.scope))
        except HTTPException as e:
            d = e.detail if isinstance(e.detail, dict) else {}
            if d.get("code") in ("untrusted", "changed") and not user["access"].admin:
                raise HTTPException(403, {"message": "An administrator must review and trust this tool on the company server before it runs.", "code": "untrusted_admin"})
            raise
    return await _call(toolhost.run_tool, tool_id, req, body.secrets)


@router.post("/tools/{tool_id}/test")
async def test(tool_id: str, body: Test, request: Request):
    _guard(request, admin=True)
    return {"checks": await _call(toolhost.contract_test, tool_id, body.secrets)}


@router.post("/tools/{tool_id}/stop")
async def stop(tool_id: str, request: Request):
    _guard(request, admin=True)
    return {"stopped": toolhost.services.stop(tool_id)}


@router.get("/services")
async def services(request: Request):
    _guard(request, admin=True)
    return {"services": toolhost.services.status()}
