"""What is free and what is Enterprise.

Devvy Studio is free for everyone. The only paid offering is Enterprise; Pro is no longer sold, and a
Pro licence issued before keeps the AI features (policy.json "legacy_pro") until its support period
or subscription ends.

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
    """The lowest plan that may use `path` (the request path after /api). "pro" routes are the AI
    routes: a legacy Pro licence or Enterprise (no Pro licence can be bought any more)."""
    p = policy or current()
    if _matches(path, p.get("enterprise", {}).get("routes")):
        return "enterprise"
    if _matches(path, p.get("pro", {}).get("routes")):
        return "pro"
    return "community"


def route_needs_licence(path: str, policy: Optional[dict] = None) -> bool:
    """`path` is the request path after /api. True for the AI routes and Enterprise routes."""
    return route_plan(path, policy) != "community"


def legacy_pro_features(policy: Optional[dict] = None) -> list:
    """The Enterprise features a Pro licence issued before Pro was retired keeps."""
    p = policy or current()
    return list((p.get("legacy_pro") or {}).get("features") or [])


def features_for(plan: Optional[str], policy: Optional[dict] = None) -> list:
    """Names of the features `plan` unlocks: every free feature, the plan's own, and for a legacy Pro
    licence the AI features it was sold with."""
    p = policy or current()
    have = rank(plan)
    names = {k for k, f in (p.get("features") or {}).items() if rank(f.get("plan")) <= have}
    if have >= PLAN_RANK["pro"]:
        names.update(legacy_pro_features(p))
    return sorted(names)


def for_older_engines(policy: Optional[dict] = None) -> dict:
    """The policy as the licence server signs it for every engine. Engines before version 8 do not read
    "legacy_pro"; they compare plans only. For them each legacy Pro feature is marked "pro", which to
    them means a Pro licence or Enterprise, so a Pro licence keeps its AI features on an older build
    while Free users get everything else. An engine of this version or later ignores a signed policy
    whose version is not higher than its own, so it keeps the bundled one."""
    p = json.loads(json.dumps(policy or bundled()))
    for name in legacy_pro_features(p):
        if name in (p.get("features") or {}):
            p["features"][name]["plan"] = "pro"
    return p


def public_view(policy: Optional[dict] = None) -> dict:
    """The part of the policy the app needs: which features are Enterprise, and which a legacy Pro
    licence keeps."""
    p = policy or current()
    pro = p.get("pro", {})
    return {
        "version": p.get("version", 0),
        "categories": pro.get("categories", []),
        "tools": pro.get("tools", []),
        "modes": pro.get("modes", []),
        "all_backend_modes": bool(pro.get("all_backend_modes", False)),
        "legacy_pro": legacy_pro_features(p),
        "features": {k: {"plan": f.get("plan", "community"), "name": f.get("name", k), "detail": f.get("detail", "")}
                     for k, f in (p.get("features") or {}).items()},
    }
