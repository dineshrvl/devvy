"""Licence handling on the customer's machine.

Activation is the only step that needs the internet. After it, the signed activation is
verified on this device every time, with no network. When the app happens to be online
it quietly asks the licence server whether the licence was revoked or its support period
was extended; failure to reach the server never takes a licence away.

Devvy Studio is free without any licence. A licence (Enterprise, or a Pro licence bought before Pro
was retired) adds the Enterprise features; see policy.py.
"""
import json
import os
import time
from datetime import date
from pathlib import Path
from typing import Optional

import httpx
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from . import keys, policy, tokens
from .device import data_dir, device_id, device_name

SERVER_URL = os.environ.get("DEVVY_LICENSE_SERVER_URL", "https://api.thedevvy.com").rstrip("/")


def oss_line() -> bool:
    """The open-source line (DEVVY_LINE=oss, set by the open-source VS Code extension when it starts the
    engine): the engine never contacts the licence server. A licence already on this device still counts
    (it is verified offline); activating, releasing and refreshing one belong to the commercial edition."""
    return os.environ.get("DEVVY_LINE", "").strip().lower() == "oss"


_FILE = "license.token"
_STATE = "license-state.json"
_REFRESH_EVERY = 24 * 3600

router = APIRouter(prefix="/license", tags=["license"])


def build_info() -> dict:
    f = Path(__file__).resolve().parent.parent / "version.json"
    try:
        return json.loads(f.read_text(encoding="utf-8"))
    except Exception:
        return {"version": "0.0.0", "released": "1970-01-01"}


def _read_token() -> Optional[str]:
    f = data_dir() / _FILE
    return f.read_text(encoding="utf-8").strip() if f.exists() else None


def _write_token(token: Optional[str]) -> None:
    f = data_dir() / _FILE
    if token is None:
        f.unlink(missing_ok=True)
    else:
        f.write_text(token, encoding="utf-8")
        try:
            os.chmod(f, 0o600)
        except OSError:
            pass


def _state() -> dict:
    f = data_dir() / _STATE
    try:
        return json.loads(f.read_text(encoding="utf-8"))
    except Exception:
        return {}


def _save_state(**patch) -> None:
    s = {**_state(), **patch}
    (data_dir() / _STATE).write_text(json.dumps(s), encoding="utf-8")


UNLOCK_ENV = "DEVVY_EDITION_UNLOCKED"


def edition_unlocked() -> bool:
    """A company edition built without licensing (edition.json "licensing": false, see
    docs/guide/company-edition.md): its launcher starts this engine with DEVVY_EDITION_UNLOCKED=1 and
    every caller is treated as Enterprise, with every feature. Only the process environment, fixed when
    the engine is launched, turns it on: no request, setting or file can."""
    return os.environ.get(UNLOCK_ENV) == "1"


def evaluate(token: Optional[str] = None) -> dict:
    """Decide what this device is entitled to. Never raises and never uses the network."""
    token = _read_token() if token is None else token
    build = build_info()
    base = {
        # Free features are listed for everyone, so an app that checks the list unlocks them too.
        "plan": "community", "pro": False, "enterprise": False, "features": policy.features_for("community"),
        "activated": False, "reason": "",
        "device": {"id": device_id()[:8], "name": device_name()},
        "build": build, "policy": policy.public_view(),
    }
    if edition_unlocked():
        return {**base, "plan": "enterprise", "pro": True, "enterprise": True, "edition": True,
                "features": policy.features_for("enterprise")}
    if not token:
        return base
    try:
        p = tokens.verify(token)
    except tokens.TokenError as e:
        return {**base, "reason": str(e)}
    if p.get("typ") != "activation":
        return {**base, "reason": "This file is not a device activation."}
    if p.get("device") != device_id():
        return {**base, "reason": "This licence was activated on a different computer. Activate it here with your key."}
    info = {
        **base, "activated": True,
        "licence": {
            "id": p.get("lid"), "plan": p.get("plan"), "name": p.get("name"), "email": p.get("email"),
            "key_hint": p.get("key_hint"), "max_devices": p.get("max_devices"),
            "activated_at": p.get("activated_at"), "support_until": p.get("support_until"),
            # "subscription" or "one_time"; None for an activation made before the server sent it
            # (it arrives with the next refresh). expires_at: end of a subscription's paid period.
            "kind": p.get("kind"), "expires_at": p.get("expires_at"),
        },
    }
    if _state().get("revoked"):
        ended = _state().get("expired")
        if ended:
            return {**info, "reason": f"Your subscription ended on {ended}. Everything free keeps working; "
                                      "the app checks again the next time it is online."}
        return {**info, "reason": "This licence was revoked. Contact support if you think this is a mistake."}
    # Perpetual: a build released while support was active stays unlocked forever.
    # The comparison uses the build's release date, never the clock, so changing the
    # system date does nothing.
    try:
        covered = date.fromisoformat(build["released"]) <= date.fromisoformat(str(p.get("support_until")))
    except Exception:
        covered = False
    if not covered:
        return {**info, "reason": (f"Your licence covers versions released up to {p.get('support_until')}. "
                                   f"This version ({build['version']}) is newer. Renew support to unlock it, "
                                   "or keep using the earlier version, which stays unlocked forever.")}
    plan = p.get("plan", "pro")
    if plan not in policy.PLAN_RANK or plan == "community":
        return {**info, "reason": f"This licence is for an unknown plan ({plan}). Update Devvy Studio."}
    return {**info, "plan": plan, "pro": policy.rank(plan) >= 1, "enterprise": policy.rank(plan) >= 2,
            "features": policy.features_for(plan)}


def is_pro() -> bool:
    return bool(evaluate().get("pro"))


async def _post(path: str, body: dict, timeout: float = 20) -> dict:
    if oss_line():
        raise HTTPException(409, "Licences are part of the commercial desktop edition. This open-source build does not contact a licence server.")
    async with httpx.AsyncClient(timeout=timeout) as client:
        r = await client.post(f"{SERVER_URL}/api/licensing{path}", json=body)
    try:
        data = r.json()
    except Exception:
        data = {}
    if r.status_code >= 400:
        raise HTTPException(r.status_code if r.status_code < 500 else 502, data.get("detail") or "The licence server could not process this request.")
    return data


async def refresh_if_due(force: bool = False) -> None:
    """Quiet check for revocation or a renewed support period. Offline is fine."""
    token = _read_token()
    if not token or edition_unlocked():
        return
    if not force and time.time() - float(_state().get("refreshed_at", 0)) < _REFRESH_EVERY:
        return
    try:
        data = await _post("/refresh", {"token": token}, timeout=8)
    except Exception:
        return  # offline or server down: nothing changes
    _save_state(refreshed_at=time.time(), revoked=bool(data.get("revoked")),
                expired=data.get("expires_at") if data.get("expired") else None)
    new_token = data.get("token")
    if new_token:
        try:
            if tokens.verify(new_token).get("device") == device_id():
                _write_token(new_token)
        except tokens.TokenError:
            pass
    if data.get("policy"):
        try:
            policy.accept_signed(data["policy"])
        except tokens.TokenError:
            pass


def _no_licensing() -> None:
    """An edition without licensing never talks to the licence server."""
    if edition_unlocked():
        raise HTTPException(409, "This edition has no licensing: every feature is already on.")


class ActivateBody(BaseModel):
    key: str = Field(max_length=80)


@router.get("/status")
async def status():
    await refresh_if_due()
    return evaluate()


@router.post("/activate")
async def activate(body: ActivateBody):
    _no_licensing()
    if not keys.is_well_formed(body.key):
        raise HTTPException(400, "That key is not valid. Check it for typos; keys look like DVY-XXXXX-XXXXX-XXXXX-XXXXX-XXXXX.")
    try:
        data = await _post("/activate", {
            "key": keys.normalise(body.key), "device_id": device_id(), "device_name": device_name(),
            "app_version": build_info()["version"],
        })
    except httpx.HTTPError:
        raise HTTPException(503, "The licence server could not be reached. Activation needs an internet connection, once.")
    token = data.get("token", "")
    try:
        payload = tokens.verify(token)
    except tokens.TokenError as e:
        raise HTTPException(502, f"The licence server sent an invalid response. {e}")
    if payload.get("device") != device_id():
        raise HTTPException(502, "The licence server sent an activation for a different device.")
    _write_token(token)
    _save_state(refreshed_at=time.time(), revoked=False)
    if data.get("policy"):
        try:
            policy.accept_signed(data["policy"])
        except tokens.TokenError:
            pass
    return evaluate()


@router.post("/deactivate")
async def deactivate():
    """Release this device so the licence can be used on another one."""
    _no_licensing()
    token = _read_token()
    if not token:
        return evaluate()
    try:
        await _post("/deactivate", {"token": token})
    except httpx.HTTPError:
        raise HTTPException(503, "The licence server could not be reached. Releasing a device needs an internet connection so the seat is freed.")
    _write_token(None)
    _save_state(revoked=False)
    return evaluate()


@router.post("/refresh")
async def refresh():
    await refresh_if_due(force=True)
    return evaluate()


async def enforce(request: Request, call_next):
    """Middleware for the desktop backend: the AI routes and Enterprise routes answer 402 without a
    licence that includes them. Everything else is free. An AI route ("pro" in the policy) takes a
    legacy Pro licence or Enterprise; Pro is no longer sold, so the answer names Enterprise."""
    path = request.url.path
    if request.method != "OPTIONS" and path.startswith("/api/"):
        sub = path[len("/api"):]
        need = policy.route_plan(sub)
        if need != "community" and policy.rank(evaluate().get("plan")) < policy.rank(need):
            what = "AI features are" if need == "pro" else "This is"
            how = ("It is in the commercial desktop edition." if oss_line()
                   else "Talk to us at thedevvy.com/enterprise, or activate your licence in Settings.")
            return JSONResponse(status_code=402, content={
                "detail": f"{what} part of Devvy Studio Enterprise. Everything else is free. {how}",
                "code": "enterprise_required", "plan": "enterprise",
            })
    return await call_next(request)
