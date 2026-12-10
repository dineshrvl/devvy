"""Company server settings, from the environment (docs/guide/company-server.md).

The server refuses to start in company mode unless sign-in is set up completely: a company server
runs programs for its users, so it must never answer anyone it has not identified.

    DEVVY_COMPANY_SERVER=1                    turn company server mode on
    DEVVY_COMPANY_URL=https://devvy.corp      the address people open (redirects, cookies, CORS)
    DEVVY_COMPANY_SECRET_KEY=<32+ bytes>      server key: encrypts secrets at rest, signs login state
    DEVVY_COMPANY_AUTH=oidc | proxy           how people sign in

  OIDC (authorization code + PKCE; Google Workspace, Microsoft Entra, Okta, Keycloak...):
    DEVVY_OIDC_ISSUER, DEVVY_OIDC_CLIENT_ID, DEVVY_OIDC_CLIENT_SECRET (optional with PKCE)
    DEVVY_OIDC_SCOPES="openid email profile"  DEVVY_OIDC_GROUPS_CLAIM=groups
  Reverse proxy (oauth2-proxy, Caddy forward_auth...): the user comes in a header set by the proxy,
  believed only from the proxy's own address:
    DEVVY_COMPANY_PROXY_USER_HEADER=X-Forwarded-User   DEVVY_COMPANY_PROXY_EMAIL_HEADER=X-Forwarded-Email
    DEVVY_COMPANY_PROXY_GROUPS_HEADER=X-Forwarded-Groups
    DEVVY_COMPANY_TRUSTED_PROXIES=127.0.0.1,::1   addresses or networks (CIDR)

  Who may do what:
    DEVVY_COMPANY_ROLES=/config/roles.json   roles from IdP groups (see roles.py); without it everyone
                                             gets the "everyone" role and DEVVY_COMPANY_ADMINS are admins
    DEVVY_COMPANY_ADMINS=it@corp.com,group:devvy-admins
    DEVVY_COMPANY_ALLOWED_DOMAINS=corp.com   only these e-mail domains may sign in (empty: any the IdP lets in)

  Limits: DEVVY_COMPANY_MAX_RUNS_PER_USER=2 (at once), DEVVY_COMPANY_MAX_RUNS=16 (at once, everyone),
    DEVVY_COMPANY_RUNS_PER_MINUTE=30, DEVVY_COMPANY_REQUESTS_PER_MINUTE=600, DEVVY_COMPANY_MAX_TIMEOUT_S=300,
    DEVVY_COMPANY_MAX_MEMORY_MB=1024, DEVVY_COMPANY_MAX_UPLOAD_MB=100, DEVVY_COMPANY_USER_QUOTA_MB=50
  Sessions: DEVVY_COMPANY_SESSION_HOURS=12 (browser), DEVVY_COMPANY_TOKEN_MINUTES=60 (desktop and VS Code
    bearer tokens), DEVVY_COMPANY_TOKEN_MAX_DAYS=7 (refresh without signing in again)
  Other: DEVVY_COMPANY_DATA=<data dir>/company, DEVVY_COMPANY_ORIGINS (more allowed origins),
    DEVVY_COMPANY_FILE_AREAS=media,pdf,office,ocr,image, DEVVY_COMPANY_PRIVATE_NETWORK=1 (the HTTP
    client may reach internal addresses; never loopback or cloud metadata), DEVVY_COMPANY_AUDIT_DAYS=180
"""
from __future__ import annotations

import base64
import binascii
import ipaddress
import os
from dataclasses import dataclass, field
from pathlib import Path
from typing import List, Mapping, Optional, Tuple
from urllib.parse import urlsplit


class ConfigError(RuntimeError):
    """Company mode is on but not set up safely: the server does not start."""


def enabled(env: Mapping[str, str] = os.environ) -> bool:
    return env.get("DEVVY_COMPANY_SERVER") == "1"


DEFAULT_FILE_AREAS = ("media", "pdf", "office", "ocr", "image")
# Engine areas a role may be given (roles.py). Everything else under /api is never served.
GRANTABLE_AREAS = ("http", "net", "html", "latex", "exec", "ssh")
# Origins the desktop app (Tauri) and VS Code webviews call from; they use bearer tokens, not cookies.
CLIENT_ORIGIN_REGEX = r"^(vscode-webview://[a-z0-9-]+|tauri://localhost|https?://tauri\.localhost)$"


@dataclass
class Config:
    auth: str
    base_url: str
    secret_key: bytes
    data_dir: Path
    name: str = "Company server"
    issuer: str = ""
    client_id: str = ""
    client_secret: str = ""
    scopes: str = "openid email profile"
    groups_claim: str = "groups"
    proxy_user_header: str = "x-forwarded-user"
    proxy_email_header: str = "x-forwarded-email"
    proxy_groups_header: str = "x-forwarded-groups"
    trusted_proxies: Tuple = ()
    allowed_domains: List[str] = field(default_factory=list)
    admins: List[str] = field(default_factory=list)
    roles_file: Optional[Path] = None
    session_hours: float = 12
    token_minutes: float = 60
    token_max_days: float = 7
    max_runs_per_user: int = 2
    max_runs: int = 16
    runs_per_minute: int = 30
    requests_per_minute: int = 600
    max_timeout_s: float = 300
    max_memory_mb: float = 1024
    max_upload_mb: int = 100
    user_quota_mb: int = 50
    audit_days: int = 180
    file_areas: Tuple[str, ...] = DEFAULT_FILE_AREAS
    private_network: bool = True
    extra_origins: List[str] = field(default_factory=list)

    @property
    def secure(self) -> bool:
        return self.base_url.startswith("https://")

    @property
    def origin(self) -> str:
        p = urlsplit(self.base_url)
        return f"{p.scheme}://{p.netloc}"

    @property
    def cookie_name(self) -> str:
        # __Host-: only over https, for this host only, path / (no subdomain can set or read it).
        return "__Host-devvy_session" if self.secure else "devvy_session"

    @property
    def login_cookie(self) -> str:
        return "__Host-devvy_login" if self.secure else "devvy_login"

    @property
    def redirect_uri(self) -> str:
        return f"{self.base_url}/api/company/auth/callback"

    def origins(self) -> List[str]:
        return [self.origin, *self.extra_origins]

    def proxy_trusted(self, peer: str) -> bool:
        try:
            ip = ipaddress.ip_address((peer or "").strip("[]"))
        except ValueError:
            return False
        return any(ip in net for net in self.trusted_proxies)


def _num(env: Mapping[str, str], name: str, default: float, lo: float, hi: float) -> float:
    raw = env.get(name)
    if raw is None or raw == "":
        return default
    try:
        v = float(raw)
    except ValueError:
        raise ConfigError(f"{name} must be a number.")
    if not lo <= v <= hi:
        raise ConfigError(f"{name} must be between {lo:g} and {hi:g}.")
    return v


def _key(raw: str) -> bytes:
    raw = (raw or "").strip()
    for decode in (lambda s: base64.urlsafe_b64decode(s + "=" * (-len(s) % 4)), bytes.fromhex):
        try:
            b = decode(raw)
            if len(b) >= 32:
                return b
        except (binascii.Error, ValueError):
            pass
    b = raw.encode()
    if len(b) >= 32:
        return b
    raise ConfigError("DEVVY_COMPANY_SECRET_KEY must hold at least 32 random bytes "
                      "(for example: python -c \"import secrets; print(secrets.token_urlsafe(48))\").")


def _list(env: Mapping[str, str], name: str) -> List[str]:
    return [x.strip() for x in (env.get(name) or "").split(",") if x.strip()]


def load(env: Mapping[str, str] = os.environ) -> Config:
    """The settings, checked. Raises ConfigError when company mode would not be safe to serve."""
    if not enabled(env):
        raise ConfigError("DEVVY_COMPANY_SERVER is not 1.")
    if env.get("DEVVY_PUBLIC") == "1" or env.get("DEVVY_LICENSE_SERVER") == "1":
        raise ConfigError("A company server is never the public Devvy server: unset DEVVY_PUBLIC and DEVVY_LICENSE_SERVER.")
    if env.get("DEVVY_ENGINE_KEY") or env.get("DEVVY_ENGINE_REMOTE") == "1":
        raise ConfigError("A company server is not a local engine or a remote runner: unset DEVVY_ENGINE_KEY and DEVVY_ENGINE_REMOTE.")
    auth = (env.get("DEVVY_COMPANY_AUTH") or "").strip().lower()
    if auth not in ("oidc", "proxy"):
        raise ConfigError("Set DEVVY_COMPANY_AUTH to oidc or proxy: a company server never runs without sign-in.")
    base = (env.get("DEVVY_COMPANY_URL") or "").strip().rstrip("/")
    p = urlsplit(base)
    local = p.hostname in ("localhost", "127.0.0.1")
    if p.scheme not in ("https", "http") or not p.netloc or p.path or (p.scheme == "http" and not local):
        raise ConfigError("DEVVY_COMPANY_URL must be the https:// address people open, without a path (http only for localhost).")
    if "DEVVY_COMPANY_SECRET_KEY" not in env:
        raise ConfigError("Set DEVVY_COMPANY_SECRET_KEY (at least 32 random bytes): it encrypts secrets at rest.")
    cfg = Config(auth=auth, base_url=base, secret_key=_key(env["DEVVY_COMPANY_SECRET_KEY"]),
                 data_dir=Path(env.get("DEVVY_COMPANY_DATA") or Path(env.get("DEVVY_DATA_DIR") or "/data") / "company"))
    cfg.name = (env.get("DEVVY_COMPANY_NAME") or cfg.name).strip()[:80]
    if auth == "oidc":
        cfg.issuer = (env.get("DEVVY_OIDC_ISSUER") or "").strip().rstrip("/")
        cfg.client_id = (env.get("DEVVY_OIDC_CLIENT_ID") or "").strip()
        cfg.client_secret = env.get("DEVVY_OIDC_CLIENT_SECRET") or ""
        if not cfg.issuer.startswith("https://") and not (cfg.issuer.startswith("http://") and local):
            raise ConfigError("Set DEVVY_OIDC_ISSUER to your identity provider's https:// issuer.")
        if not cfg.client_id:
            raise ConfigError("Set DEVVY_OIDC_CLIENT_ID.")
        cfg.scopes = env.get("DEVVY_OIDC_SCOPES") or cfg.scopes
        if "openid" not in cfg.scopes.split():
            raise ConfigError("DEVVY_OIDC_SCOPES must include openid.")
        cfg.groups_claim = env.get("DEVVY_OIDC_GROUPS_CLAIM") or cfg.groups_claim
    else:
        cfg.proxy_user_header = (env.get("DEVVY_COMPANY_PROXY_USER_HEADER") or cfg.proxy_user_header).lower()
        cfg.proxy_email_header = (env.get("DEVVY_COMPANY_PROXY_EMAIL_HEADER") or cfg.proxy_email_header).lower()
        cfg.proxy_groups_header = (env.get("DEVVY_COMPANY_PROXY_GROUPS_HEADER") or cfg.proxy_groups_header).lower()
    proxies = _list(env, "DEVVY_COMPANY_TRUSTED_PROXIES") or ["127.0.0.1", "::1"]
    try:
        cfg.trusted_proxies = tuple(ipaddress.ip_network(x, strict=False) for x in proxies)
    except ValueError as e:
        raise ConfigError(f"DEVVY_COMPANY_TRUSTED_PROXIES: {e}")
    cfg.allowed_domains = [d.lower().lstrip("@") for d in _list(env, "DEVVY_COMPANY_ALLOWED_DOMAINS")]
    cfg.admins = [a.lower() for a in _list(env, "DEVVY_COMPANY_ADMINS")]
    if env.get("DEVVY_COMPANY_ROLES"):
        cfg.roles_file = Path(env["DEVVY_COMPANY_ROLES"])
        if not cfg.roles_file.is_file():
            raise ConfigError(f"DEVVY_COMPANY_ROLES: {cfg.roles_file} is not a file.")
    cfg.session_hours = _num(env, "DEVVY_COMPANY_SESSION_HOURS", 12, 0.1, 24 * 30)
    cfg.token_minutes = _num(env, "DEVVY_COMPANY_TOKEN_MINUTES", 60, 1, 24 * 60)
    cfg.token_max_days = _num(env, "DEVVY_COMPANY_TOKEN_MAX_DAYS", 7, 0, 90)
    cfg.max_runs_per_user = int(_num(env, "DEVVY_COMPANY_MAX_RUNS_PER_USER", 2, 1, 100))
    cfg.max_runs = int(_num(env, "DEVVY_COMPANY_MAX_RUNS", 16, 1, 1000))
    cfg.runs_per_minute = int(_num(env, "DEVVY_COMPANY_RUNS_PER_MINUTE", 30, 1, 10000))
    cfg.requests_per_minute = int(_num(env, "DEVVY_COMPANY_REQUESTS_PER_MINUTE", 600, 10, 100000))
    cfg.max_timeout_s = _num(env, "DEVVY_COMPANY_MAX_TIMEOUT_S", 300, 1, 3600)
    cfg.max_memory_mb = _num(env, "DEVVY_COMPANY_MAX_MEMORY_MB", 1024, 32, 65536)
    cfg.max_upload_mb = int(_num(env, "DEVVY_COMPANY_MAX_UPLOAD_MB", 100, 1, 2048))
    cfg.user_quota_mb = int(_num(env, "DEVVY_COMPANY_USER_QUOTA_MB", 50, 1, 10240))
    cfg.audit_days = int(_num(env, "DEVVY_COMPANY_AUDIT_DAYS", 180, 1, 3650))
    areas = _list(env, "DEVVY_COMPANY_FILE_AREAS")
    if areas:
        cfg.file_areas = tuple(a for a in areas if a.isidentifier() and a in DEFAULT_FILE_AREAS + ("html", "latex"))
    cfg.private_network = env.get("DEVVY_COMPANY_PRIVATE_NETWORK", "1") != "0"
    for o in _list(env, "DEVVY_COMPANY_ORIGINS"):
        po = urlsplit(o)
        if not po.scheme or not po.netloc or po.path not in ("", "/"):
            raise ConfigError(f"DEVVY_COMPANY_ORIGINS: {o} is not an origin (scheme://host[:port]).")
        cfg.extra_origins.append(f"{po.scheme}://{po.netloc}")
    return cfg
