"""Add-ons (/api/studio/addons): large packages a tool downloads on first use (backend/addons.py).

    GET    /api/studio/addons                 every add-on with its state on this computer
    GET    /api/studio/addons/{name}          one add-on: not-installed, downloading (done/total), installed, failed, bundled
    POST   /api/studio/addons/{name}/install  start the download (the app asks the user first)
    DELETE /api/studio/addons/{name}          remove it (it is downloaded again when needed); stops a download in progress

Models (the speech-to-text tools' Whisper models) are add-ons of kind "model": the same routes, a
data file instead of a wheel.

Engine only, like db_routes.py: never on the public server (NEVER_PUBLIC lists "addons"), not for
websites paired with the engine, not on a remote runner.
"""
from __future__ import annotations

from fastapi import APIRouter, HTTPException, Request
from starlette.concurrency import run_in_threadpool

import addons

from .db_routes import guard

router = APIRouter(prefix="/addons", tags=["studio-addons"])


def _known(name: str) -> str:
    if name not in addons.ADDONS:
        raise HTTPException(404, f"There is no add-on called {name}.")
    return name


@router.get("")
async def list_addons(request: Request):
    guard(request)
    return {"addons": [addons.status(n) for n in addons.ADDONS]}


@router.get("/{name}")
async def one(name: str, request: Request):
    guard(request)
    return addons.status(_known(name))


@router.post("/{name}/install")
async def install(name: str, request: Request):
    guard(request)
    _known(name)
    why = addons.unavailable_reason(name)
    if why:
        raise HTTPException(400, why)
    return addons.start_install(name)


@router.delete("/{name}")
async def remove(name: str, request: Request):
    guard(request)
    await run_in_threadpool(addons.remove, _known(name))
    return addons.status(name)
