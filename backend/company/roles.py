"""Who may do what on the company server: roles from the identity provider's groups or a config file.

roles.json (DEVVY_COMPANY_ROLES):

    {"roles": [
      {"id": "admin", "admin": true, "groups": ["devvy-admins"], "users": ["it@corp.com"], "areas": ["*"], "tools": ["*"]},
      {"id": "noc", "groups": ["network-ops"], "areas": ["http", "net"], "tools": ["*"]},
      {"id": "everyone", "default": true, "tools": ["*"]}
    ]}

A person has every role whose `groups` share a group with theirs (the IdP's groups claim, or the
proxy's groups header; `domain:<hd>` for a Google Workspace domain) or whose `users` list their
e-mail, plus every `default` role. Their permissions are the union:

- tools:  onboarded tools they may see and run, by id ("*": all). A tool's own devvy-tool.json
          `access.roles` narrows it further (only those roles).
- areas:  engine areas beyond the file tools: http (HTTP client), net (network checks), html, latex,
          exec (Python and shell steps: a shell on the server; give it only to people you would
          give a login), ssh. "*" is every one of them.
- admin:  add, trust and remove tools, set organisation secrets, read the audit log.

Without a file: everyone has {"tools": ["*"]} and no extra areas; DEVVY_COMPANY_ADMINS (e-mails, or
group:<name>) are admins with every area.
"""
from __future__ import annotations

import json
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Dict, List, Optional, Set

from .config import GRANTABLE_AREAS, Config, ConfigError


@dataclass
class Access:
    roles: List[str] = field(default_factory=list)
    tools: Set[str] = field(default_factory=set)
    areas: Set[str] = field(default_factory=set)
    admin: bool = False

    def may_use_tool(self, tool_id: str, manifest_roles: Optional[List[str]] = None) -> bool:
        if "*" not in self.tools and tool_id not in self.tools:
            return False
        if manifest_roles:
            return bool({r.lower() for r in manifest_roles} & {r.lower() for r in self.roles}) or self.admin
        return True

    def as_json(self) -> Dict[str, Any]:
        return {"roles": self.roles, "tools": sorted(self.tools), "areas": sorted(self.areas), "admin": self.admin}


def _areas(v: Any) -> Set[str]:
    items = v if isinstance(v, list) else []
    if "*" in items:
        return set(GRANTABLE_AREAS)
    return {a for a in items if a in GRANTABLE_AREAS}


class Roles:
    def __init__(self, cfg: Config):
        self.cfg = cfg
        self.defs: List[Dict[str, Any]] = []
        if cfg.roles_file:
            self.defs = load_file(cfg.roles_file)

    def access(self, email: str, groups: List[str]) -> Access:
        email = (email or "").lower()
        gset = {g.lower() for g in groups}
        out = Access()
        if not self.defs:
            out.roles.append("everyone")
            out.tools.add("*")
            if email in self.cfg.admins or any(f"group:{g}" in self.cfg.admins for g in gset):
                out.roles.append("admin")
                out.admin = True
                out.areas |= set(GRANTABLE_AREAS)
            return out
        for r in self.defs:
            member = r.get("default") is True or email in r["users"] or bool(gset & r["groups"])
            if not member:
                continue
            out.roles.append(r["id"])
            out.tools |= set(r["tools"])
            out.areas |= r["areas"]
            out.admin = out.admin or r.get("admin") is True
        return out


def load_file(path: Path) -> List[Dict[str, Any]]:
    try:
        data = json.loads(Path(path).read_text("utf-8"))
    except (OSError, ValueError) as e:
        raise ConfigError(f"DEVVY_COMPANY_ROLES: {e}")
    roles = data.get("roles") if isinstance(data, dict) else None
    if not isinstance(roles, list) or not roles:
        raise ConfigError("DEVVY_COMPANY_ROLES: the file needs a non-empty \"roles\" list.")
    out = []
    for r in roles:
        if not isinstance(r, dict) or not isinstance(r.get("id"), str) or not r["id"]:
            raise ConfigError("DEVVY_COMPANY_ROLES: every role needs an id.")
        out.append({"id": r["id"], "admin": r.get("admin") is True, "default": r.get("default") is True,
                    "groups": {str(g).lower() for g in r.get("groups") or []},
                    "users": {str(u).lower() for u in r.get("users") or []},
                    "tools": [str(t) for t in r.get("tools") or []], "areas": _areas(r.get("areas"))})
    return out
