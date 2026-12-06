"""What is free and what is Pro.

The bundled policy.json is the default. The licence server can publish a newer, SIGNED
policy; clients accept it only if the signature verifies and the version is higher, so
what is paid can be changed later without shipping a new build and cannot be edited locally.
"""
import json
from pathlib import Path
from typing import Optional

from . import tokens
from .device import data_dir

_BUNDLED = Path(__file__).with_name("policy.json")
_CACHE_NAME = "policy.token"


def bundled() -> dict:
    return json.loads(_BUNDLED.read_text(encoding="utf-8"))


def current() -> dict:
    base = bundled()
    cached = data_dir() / _CACHE_NAME
    if cached.exists():
        try:
            payload = tokens.verify(cached.read_text(encoding="utf-8"))
            remote = payload.get("policy")
            if payload.get("typ") == "policy" and isinstance(remote, dict) and int(remote.get("version", 0)) > int(base.get("version", 0)):
                return remote
        except Exception:
            pass  # a bad or tampered file is ignored; the bundled policy applies
    return base


def accept_signed(token: str) -> bool:
    """Store a signed policy from the licence server. Returns True if it is now in force."""
    payload = tokens.verify(token)
    if payload.get("typ") != "policy" or not isinstance(payload.get("policy"), dict):
        raise tokens.TokenError("Not a policy token.")
    if int(payload["policy"].get("version", 0)) <= int(bundled().get("version", 0)):
        return False
    (data_dir() / _CACHE_NAME).write_text(token, encoding="utf-8")
    return True


PLAN_RANK = {"community": 0, "pro": 1, "enterprise": 2}


def rank(plan: Optional[str]) -> int:
    return PLAN_RANK.get(plan or "community", 0)


def _matches(path: str, routes) -> bool:
    return any(path == r or path.startswith(r.rstrip("/") + "/") for r in routes or [])


def route_plan(path: str, policy: Optional[dict] = None) -> str:
    """The lowest plan that may use `path` (the request path after /api)."""
    p = policy or current()
    if _matches(path, p.get("enterprise", {}).get("routes")):
        return "enterprise"
    if _matches(path, p.get("pro", {}).get("routes")):
        return "pro"
    return "community"


def route_needs_pro(path: str, policy: Optional[dict] = None) -> bool:
    """`path` is the request path after /api. True for Pro and Enterprise routes."""
    return route_plan(path, policy) != "community"


def features_for(plan: Optional[str], policy: Optional[dict] = None) -> list:
    """Names of the paid features `plan` unlocks."""
    p = policy or current()
    have = rank(plan)
    return sorted(k for k, f in (p.get("features") or {}).items() if rank(f.get("plan")) <= have)


def public_view(policy: Optional[dict] = None) -> dict:
    """The part of the policy the app needs to show locks, badges and the upgrade dialog."""
    p = policy or current()
    pro = p.get("pro", {})
    return {
        "version": p.get("version", 0),
        "categories": pro.get("categories", []),
        "tools": pro.get("tools", []),
        "modes": pro.get("modes", []),
        "all_backend_modes": bool(pro.get("all_backend_modes", False)),
        "features": {k: {"plan": f.get("plan", "pro"), "name": f.get("name", k), "detail": f.get("detail", "")}
                     for k, f in (p.get("features") or {}).items()},
    }
