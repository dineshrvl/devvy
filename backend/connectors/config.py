"""Provider settings: OAuth endpoints, scopes, and where the client ID comes from.

A client ID is read from the user's own setting first ("use my own client ID", kept in the app data
directory), then from the environment (what an official build ships with). Client secrets, where a
provider issues one for desktop apps, are kept in the keychain, never in the settings file.
"""
from __future__ import annotations

import json
import os
from dataclasses import dataclass, field
from typing import Dict, List, Optional

from .base import BadRequest, NotConfigured
from .paths import connect_dir, write_private
from .secrets_store import SecretStore

DEFAULT_REDIRECT_BASE = "http://127.0.0.1:8001"


@dataclass(frozen=True)
class ProviderSpec:
    key: str
    name: str
    env: str
    auth_url: str
    token_url: str
    scopes_minimal: List[str]
    scopes_full: List[str]
    extra_auth: Dict[str, str]
    secret: str                      # "required", "optional" or "none"
    setup: List[str]
    revoke_note: str = ""


PROVIDERS: Dict[str, ProviderSpec] = {
    "google": ProviderSpec(
        key="google", name="Google Drive and Sheets", env="DEVVY_GOOGLE",
        auth_url="https://accounts.google.com/o/oauth2/v2/auth",
        token_url="https://oauth2.googleapis.com/token",
        scopes_minimal=["https://www.googleapis.com/auth/drive.file"],
        scopes_full=["https://www.googleapis.com/auth/drive.file", "https://www.googleapis.com/auth/drive.readonly",
                     "https://www.googleapis.com/auth/spreadsheets"],
        extra_auth={"access_type": "offline", "prompt": "consent", "include_granted_scopes": "true"},
        secret="required",
        setup=[
            'About 10 minutes, once. Your files go straight between this computer and Google: nothing passes through Devvy.',
            'Create a project (any name) at https://console.cloud.google.com/projectcreate',
            'Turn on three APIs for it (Enable on each): https://console.cloud.google.com/apis/library/drive.googleapis.com and https://console.cloud.google.com/apis/library/sheets.googleapis.com and https://console.cloud.google.com/apis/library/picker.googleapis.com',
            'Set up the sign-in screen: enter an app name and your email, choose External, and save, at https://console.cloud.google.com/auth/branding',
            'Add your own Google address (and anyone else who will use it) under Test users, or Google refuses the sign-in: https://console.cloud.google.com/auth/audience',
            'Create a client of type Desktop app and copy its client ID and client secret into the boxes below: https://console.cloud.google.com/auth/clients',
            'Optional, to pick existing files from your Drive: create an API key restricted to the Google Picker API at https://console.cloud.google.com/apis/credentials and copy the project number from https://console.cloud.google.com/home/dashboard',
            'Save, then Connect. Teams can set DEVVY_GOOGLE_CLIENT_ID and DEVVY_GOOGLE_CLIENT_SECRET (and DEVVY_GOOGLE_API_KEY, DEVVY_GOOGLE_APP_ID) on each computer instead.',
        ]),
    "microsoft": ProviderSpec(
        key="microsoft", name="OneDrive and SharePoint", env="DEVVY_MICROSOFT",
        auth_url="https://login.microsoftonline.com/{tenant}/oauth2/v2.0/authorize",
        token_url="https://login.microsoftonline.com/{tenant}/oauth2/v2.0/token",
        scopes_minimal=["Files.ReadWrite", "offline_access", "User.Read"],
        scopes_full=["Files.ReadWrite", "offline_access", "User.Read"],
        extra_auth={"prompt": "select_account"},
        secret="none",
        setup=[
            'About 5 minutes, once. Your files go straight between this computer and Microsoft: nothing passes through Devvy.',
            "Choose New registration (any name; account types: 'Accounts in any organizational directory and personal Microsoft accounts') at https://entra.microsoft.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade",
            "Under Authentication add the platform 'Mobile and desktop applications' with the redirect URI shown below. A 127.0.0.1 address is added in the app's Manifest, as described at https://github.com/dineshrvl/devvy/blob/main/docs/cloud-connections.md",
            'Under API permissions add the delegated Microsoft Graph permissions Files.ReadWrite, offline_access and User.Read.',
            'Copy the Application (client) ID from the Overview page into the box below. No client secret is used. Save, then Connect.',
            'Teams can set DEVVY_MICROSOFT_CLIENT_ID on each computer instead.',
        ],
        revoke_note="Microsoft has no way for an app to revoke its own sign-in. Disconnect deletes the tokens from this device; "
                    "to withdraw the permission itself, remove the app at https://account.live.com/consent/Manage (personal accounts) "
                    "or https://myapps.microsoft.com (work or school accounts)."),
    "dropbox": ProviderSpec(
        key="dropbox", name="Dropbox", env="DEVVY_DROPBOX",
        auth_url="https://www.dropbox.com/oauth2/authorize",
        token_url="https://api.dropboxapi.com/oauth2/token",
        scopes_minimal=["account_info.read", "files.metadata.read", "files.content.read", "files.content.write"],
        scopes_full=["account_info.read", "files.metadata.read", "files.content.read", "files.content.write", "sharing.read", "sharing.write"],
        extra_auth={"token_access_type": "offline"},
        secret="optional",
        setup=[
            'About 3 minutes, once. Your files go straight between this computer and Dropbox: nothing passes through Devvy.',
            'Create an app with Scoped access and Full Dropbox (or App folder to keep it to one folder), any name, at https://www.dropbox.com/developers/apps/create',
            'On the Permissions tab tick files.metadata.read, files.content.read and files.content.write, then Submit.',
            "On the Settings tab add the redirect URI shown below, and set 'Allow public clients (Implicit Grant & PKCE)' to Allow.",
            'Copy the App key into the box below (no secret needed). Save, then Connect.',
            'Teams can set DEVVY_DROPBOX_CLIENT_ID on each computer instead.',
        ]),
}


@dataclass
class ProviderConfig:
    provider: str
    client_id: str
    client_secret: Optional[str]
    source: str                       # "local" (the user's own client ID) or "env"
    scope_mode: str = "minimal"
    scopes: List[str] = field(default_factory=list)
    api_key: Optional[str] = None     # Google Picker
    app_id: Optional[str] = None      # Google Picker (project number)
    tenant: str = "common"            # Microsoft
    sharepoint: bool = False          # Microsoft opt-in

    @property
    def spec(self) -> ProviderSpec:
        return PROVIDERS[self.provider]

    def auth_url(self) -> str:
        return self.spec.auth_url.format(tenant=self.tenant)

    def token_url(self) -> str:
        return self.spec.token_url.format(tenant=self.tenant)


def _truthy(v) -> bool:
    return str(v).strip().lower() in ("1", "true", "yes", "on")


class ConfigStore:
    FILE = "config.json"

    def __init__(self, secrets: SecretStore, directory=None, environ=None):
        self.secrets = secrets
        self._dir = directory
        self._env = os.environ if environ is None else environ

    def _path(self):
        return (self._dir or connect_dir()) / self.FILE

    def _local(self) -> Dict[str, dict]:
        p = self._path()
        if not p.exists():
            return {}
        try:
            data = json.loads(p.read_text(encoding="utf-8"))
            return data if isinstance(data, dict) else {}
        except Exception:
            return {}

    def redirect_base(self) -> str:
        return (self._env.get("DEVVY_CONNECT_REDIRECT_BASE") or DEFAULT_REDIRECT_BASE).rstrip("/")

    def redirect_uri(self, provider: str) -> str:
        return f"{self.redirect_base()}/api/connect/{provider}/callback"

    @staticmethod
    def spec(provider: str) -> ProviderSpec:
        if provider not in PROVIDERS:
            raise BadRequest(f"Unknown provider '{provider}'.")
        return PROVIDERS[provider]

    def get(self, provider: str) -> Optional[ProviderConfig]:
        spec = self.spec(provider)
        local = self._local().get(provider) or {}
        env = lambda k: (self._env.get(f"{spec.env}_{k}") or "").strip() or None  # noqa: E731
        if local.get("client_id"):
            source, cid = "local", str(local["client_id"]).strip()
            secret = self.secrets.get(f"client-secret:{provider}")
            src = local
        elif env("CLIENT_ID"):
            source, cid, secret = "env", env("CLIENT_ID"), env("CLIENT_SECRET")
            src = {"api_key": env("API_KEY"), "app_id": env("APP_ID"), "scopes": env("SCOPES"),
                   "tenant": env("TENANT"), "sharepoint": env("SHAREPOINT")}
        else:
            return None
        mode = "full" if str(src.get("scopes") or "").lower() == "full" else "minimal"
        scopes = list(spec.scopes_full if mode == "full" else spec.scopes_minimal)
        sharepoint = provider == "microsoft" and _truthy(src.get("sharepoint") or "")
        if sharepoint:
            scopes.append("Sites.ReadWrite.All")
        return ProviderConfig(provider=provider, client_id=cid, client_secret=secret or None, source=source, scope_mode=mode,
                              scopes=scopes, api_key=src.get("api_key") or None, app_id=src.get("app_id") or None,
                              tenant=str(src.get("tenant") or "common"), sharepoint=sharepoint)

    def require(self, provider: str) -> ProviderConfig:
        cfg = self.get(provider)
        spec = self.spec(provider)
        if not cfg:
            raise NotConfigured(f"{spec.name} is not set up yet. Set {spec.env}_CLIENT_ID before starting the backend, "
                                f"or enter your own client ID in Connections.")
        if spec.secret == "required" and not cfg.client_secret:
            raise NotConfigured(f"{spec.name} also needs the client secret of the desktop OAuth client. "
                                f"Set {spec.env}_CLIENT_SECRET, or enter it with your own client ID in Connections.")
        return cfg

    def set_local(self, provider: str, values: Optional[dict]) -> None:
        """Save or (with None) remove the user's own client ID for a provider."""
        self.spec(provider)
        data = self._local()
        if values is None:
            data.pop(provider, None)
            self.secrets.delete(f"client-secret:{provider}")
        else:
            cid = str(values.get("client_id") or "").strip()
            if not cid or len(cid) > 300 or any(c.isspace() for c in cid):
                raise BadRequest("Enter the client ID exactly as the provider shows it.")
            entry = {"client_id": cid}
            for k in ("api_key", "app_id", "tenant"):
                if values.get(k):
                    entry[k] = str(values[k]).strip()
            if values.get("scopes") == "full":
                entry["scopes"] = "full"
            if values.get("sharepoint"):
                entry["sharepoint"] = True
            data[provider] = entry
            if "client_secret" in values:
                secret = str(values.get("client_secret") or "").strip()
                if secret:
                    self.secrets.set(f"client-secret:{provider}", secret)
                else:
                    self.secrets.delete(f"client-secret:{provider}")
        write_private(self._path(), json.dumps(data, indent=2).encode("utf-8"))

    def describe(self, provider: str) -> dict:
        """What the Connections screen shows. Never includes a secret."""
        spec = self.spec(provider)
        cfg = self.get(provider)
        missing = []
        if not cfg:
            missing.append(f"{spec.env}_CLIENT_ID")
        if spec.secret == "required" and not (cfg and cfg.client_secret):
            missing.append(f"{spec.env}_CLIENT_SECRET")
        return {
            "provider": provider, "name": spec.name, "configured": not missing, "missing": missing,
            "source": cfg.source if cfg else None, "client_id": cfg.client_id if cfg else None,
            "has_secret": bool(cfg and cfg.client_secret), "secret": spec.secret,
            "scope_mode": cfg.scope_mode if cfg else "minimal",
            "scopes": cfg.scopes if cfg else list(spec.scopes_minimal),
            "sharepoint": bool(cfg and cfg.sharepoint), "tenant": cfg.tenant if cfg else "common",
            "picker": bool(cfg and cfg.api_key and cfg.app_id) if provider == "google" else None,
            "redirect_uri": self.redirect_uri(provider), "setup": spec.setup, "revoke_note": spec.revoke_note,
            "env": {"client_id": f"{spec.env}_CLIENT_ID", "client_secret": f"{spec.env}_CLIENT_SECRET" if spec.secret != "none" else None},
        }
