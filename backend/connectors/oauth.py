"""Sign-in with OAuth 2.0 Authorization Code + PKCE, token refresh, and the list of connected accounts.

The backend builds the consent URL, the user approves in their own browser, and the provider
redirects to this backend's loopback address. The app never sees a password. Refresh tokens go to
the keychain; access tokens stay in this process's memory.
"""
from __future__ import annotations

import asyncio
import base64
import hashlib
import json
import logging
import secrets as pysecrets
import time
from dataclasses import dataclass
from typing import Callable, Dict, List, Optional
from urllib.parse import urlencode

import httpx

from .base import AuthError, BadRequest, Connector, ConnectorError, NotFound
from .config import ConfigStore, ProviderConfig
from .http import ApiSession
from .paths import connect_dir, write_private
from .secrets_store import KeychainError, SecretStore

logger = logging.getLogger(__name__)

FLOW_TTL = 600            # seconds a started sign-in stays valid
REFRESH_MARGIN = 90       # refresh an access token this long before it expires

DENIED = {
    "access_denied": "Sign-in was cancelled, or permission was not given.",
    "consent_required": "The account did not give the permission this app needs.",
    "interaction_required": "The provider needs you to sign in again.",
    "invalid_scope": "The OAuth app is not allowed to ask for these permissions. Check the scopes in the provider's app settings.",
    "unauthorized_client": "The OAuth app is not allowed to use this sign-in method. Check the client type and redirect URI.",
    "redirect_uri_mismatch": "The redirect URI is not registered for this OAuth app. Add the one shown in Connections.",
}


def pkce_pair() -> tuple:
    verifier = base64.urlsafe_b64encode(pysecrets.token_bytes(48)).rstrip(b"=").decode()
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()
    return verifier, challenge


@dataclass
class Flow:
    provider: str
    verifier: str
    redirect_uri: str
    client_id: str
    created: float
    status: str = "pending"       # pending, done, error
    error: Optional[str] = None
    account_id: Optional[str] = None


def _connector_class(provider: str):
    if provider == "google":
        from .google_drive import GoogleDriveConnector
        return GoogleDriveConnector
    if provider == "microsoft":
        from .microsoft import MicrosoftConnector
        return MicrosoftConnector
    if provider == "dropbox":
        from .dropbox import DropboxConnector
        return DropboxConnector
    raise BadRequest(f"Unknown provider '{provider}'.")


class OAuthManager:
    ACCOUNTS = "accounts.json"

    def __init__(self, config: ConfigStore, secrets: SecretStore, client_factory: Callable[[], httpx.AsyncClient], *,
                 directory=None, now: Callable[[], float] = time.time, sleep=asyncio.sleep):
        self.config = config
        self.secrets = secrets
        self._client_factory = client_factory
        self._dir = directory
        self._now = now
        self._sleep = sleep
        self._flows: Dict[str, Flow] = {}
        self._access: Dict[str, tuple] = {}          # account id -> (token, expires_at)
        self._locks: Dict[str, asyncio.Lock] = {}

    # -- accounts -----------------------------------------------------------------------
    def _path(self):
        return (self._dir or connect_dir()) / self.ACCOUNTS

    def accounts(self) -> List[dict]:
        p = self._path()
        if not p.exists():
            return []
        try:
            data = json.loads(p.read_text(encoding="utf-8"))
            return data if isinstance(data, list) else []
        except Exception:
            return []

    def _save_accounts(self, accounts: List[dict]) -> None:
        write_private(self._path(), json.dumps(accounts, indent=2).encode("utf-8"))

    def account(self, account_id: str) -> dict:
        for a in self.accounts():
            if a["id"] == account_id:
                return a
        raise NotFound("This account is not connected any more. Connect it again in Connections.")

    def _patch_account(self, account_id: str, **changes) -> None:
        accounts = self.accounts()
        for a in accounts:
            if a["id"] == account_id:
                a.update(changes)
        self._save_accounts(accounts)

    # -- sign-in ------------------------------------------------------------------------
    def _sweep(self) -> None:
        cutoff = self._now() - FLOW_TTL * 2
        for state in [s for s, f in self._flows.items() if f.created < cutoff]:
            del self._flows[state]

    def start(self, provider: str, login_hint: Optional[str] = None) -> dict:
        cfg = self.config.require(provider)
        self._sweep()
        verifier, challenge = pkce_pair()
        state = pysecrets.token_urlsafe(32)
        redirect_uri = self.config.redirect_uri(provider)
        self._flows[state] = Flow(provider, verifier, redirect_uri, cfg.client_id, self._now())
        params = {"client_id": cfg.client_id, "response_type": "code", "redirect_uri": redirect_uri,
                  "scope": " ".join(cfg.scopes), "state": state,
                  "code_challenge": challenge, "code_challenge_method": "S256", **cfg.spec.extra_auth}
        if login_hint and provider in ("google", "microsoft"):
            params["login_hint"] = login_hint
        return {"state": state, "auth_url": f"{cfg.auth_url()}?{urlencode(params)}", "redirect_uri": redirect_uri,
                "expires_in": FLOW_TTL}

    def flow(self, state: str) -> dict:
        f = self._flows.get(state)
        if not f:
            return {"status": "unknown"}
        if f.status == "pending" and self._now() - f.created > FLOW_TTL:
            f.status, f.error = "error", "Sign-in took too long and has expired. Start again."
        return {"status": f.status, "error": f.error, "account_id": f.account_id, "provider": f.provider}

    async def complete(self, provider: str, params: Dict[str, str]) -> dict:
        """Handle the provider's redirect. Returns the account, or raises with a plain message."""
        state = params.get("state") or ""
        f = self._flows.get(state)
        if not f or f.provider != provider:
            raise BadRequest("This sign-in was not started by this app, or it was started before the backend restarted. "
                             "Close this window and press Connect again.")
        if f.status != "pending":
            raise BadRequest("This sign-in link was already used. Press Connect again to start a new one.")

        def fail(msg: str) -> BadRequest:
            f.status, f.error, f.verifier = "error", msg, ""
            return BadRequest(msg)

        if self._now() - f.created > FLOW_TTL:
            raise fail("Sign-in took too long and has expired. Start again.")
        if params.get("error"):
            raise fail(DENIED.get(params["error"], f"The provider refused the sign-in ({params['error'][:80]})."))
        code = params.get("code")
        if not code:
            raise fail("The provider did not send a sign-in code. Start again.")
        try:
            cfg = self.config.require(provider)
            if cfg.client_id != f.client_id:
                raise BadRequest("The client ID was changed while signing in. Start again.")
            verifier, f.verifier = f.verifier, ""      # single use
            tokens = await self._token_request(cfg, {"grant_type": "authorization_code", "code": code,
                                                     "redirect_uri": f.redirect_uri, "code_verifier": verifier})
            refresh = tokens.get("refresh_token")
            access = tokens.get("access_token")
            if not access:
                raise BadRequest("The provider did not return an access token.")
            if not refresh:
                raise BadRequest("The provider did not return a refresh token, so the connection could not be kept. "
                                 "Remove this app's access in your account's security settings and connect again.")
            granted = set(str(tokens.get("scope") or "").replace(",", " ").split())
            if provider == "google" and granted and not any(s in granted for s in cfg.spec.scopes_minimal):
                raise BadRequest("Access to the files you pick was not ticked on Google's consent screen. Connect again and allow it.")
            session = ApiSession(self._client_factory(), self._static_token(access), sleep=self._sleep)
            info = await _connector_class(provider)(session, cfg).account()
            account_id = f"{provider}:{info.id}"
            stored = await asyncio.to_thread(self.secrets.set, f"refresh:{account_id}", refresh)
            self._access[account_id] = (access, self._now() + float(tokens.get("expires_in") or 3600))
            entry = {"id": account_id, "provider": provider, "name": info.name, "email": info.email,
                     "scopes": sorted(granted) if granted else cfg.scopes, "scope_mode": cfg.scope_mode,
                     "sharepoint": cfg.sharepoint, "client_id": cfg.client_id,
                     "connected_at": int(self._now()), "storage": stored, "needs_reconnect": False}
            accounts = [a for a in self.accounts() if a["id"] != account_id] + [entry]
            self._save_accounts(accounts)
            f.status, f.account_id = "done", account_id
            return entry
        except ConnectorError as e:
            raise fail(e.message)
        except KeychainError as e:
            raise fail(e.message)
        except Exception as e:  # never leak details of an unexpected failure into the page
            logger.warning("Sign-in to %s failed: %s", provider, type(e).__name__)
            raise fail("Sign-in could not be completed. Try again.")

    @staticmethod
    def _static_token(token: str):
        async def get(force: bool = False) -> str:
            if force:
                raise AuthError("The provider did not accept the new sign-in. Try again.")
            return token
        return get

    async def _token_request(self, cfg: ProviderConfig, data: dict) -> dict:
        body = {**data, "client_id": cfg.client_id}
        if cfg.client_secret:
            body["client_secret"] = cfg.client_secret
        session = ApiSession(self._client_factory(), sleep=self._sleep)
        resp = await session.request("POST", cfg.token_url(), auth=False, data=body, headers={"Accept": "application/json"},
                                     idempotent=data["grant_type"] == "refresh_token")
        try:
            payload = resp.json()
        except Exception:
            payload = {}
        if resp.status_code >= 400 or "error" in payload:
            err = str(payload.get("error") or resp.status_code)
            if err == "invalid_grant":
                if data["grant_type"] == "refresh_token":
                    raise AuthError("The provider no longer accepts this connection (it was revoked or has expired). Connect the account again.")
                raise BadRequest("The sign-in code had expired or was already used. Press Connect again.")
            if err == "invalid_client":
                raise BadRequest("The provider rejected the client ID or client secret. Check them in Connections.")
            raise BadRequest(DENIED.get(err, f"The provider refused the request ({err[:80]})."))
        return payload

    # -- tokens -------------------------------------------------------------------------
    async def access_token(self, account_id: str, force: bool = False) -> str:
        lock = self._locks.setdefault(account_id, asyncio.Lock())
        async with lock:
            cached = self._access.get(account_id)
            if cached and not force and cached[1] - self._now() > REFRESH_MARGIN:
                return cached[0]
            acct = self.account(account_id)
            cfg = self.config.require(acct["provider"])
            refresh = await asyncio.to_thread(self.secrets.get, f"refresh:{account_id}")
            if not refresh or cfg.client_id != acct.get("client_id"):
                self._patch_account(account_id, needs_reconnect=True)
                raise AuthError("Connect this account again: its saved sign-in is missing"
                                + (" because the client ID changed." if refresh else " from this device's keychain."))
            try:
                tokens = await self._token_request(cfg, {"grant_type": "refresh_token", "refresh_token": refresh})
            except AuthError:
                self._access.pop(account_id, None)
                self._patch_account(account_id, needs_reconnect=True)
                raise
            access = tokens.get("access_token")
            if not access:
                raise AuthError("The provider did not return an access token. Connect the account again.")
            if tokens.get("refresh_token") and tokens["refresh_token"] != refresh:
                await asyncio.to_thread(self.secrets.set, f"refresh:{account_id}", tokens["refresh_token"])   # rotation (Microsoft)
            self._access[account_id] = (access, self._now() + float(tokens.get("expires_in") or 3600))
            if acct.get("needs_reconnect"):
                self._patch_account(account_id, needs_reconnect=False)
            return access

    def session(self, account_id: str) -> ApiSession:
        async def token(force: bool = False) -> str:
            return await self.access_token(account_id, force)
        return ApiSession(self._client_factory(), token, sleep=self._sleep)

    def connector(self, account_id: str) -> Connector:
        acct = self.account(account_id)
        cfg = self.config.require(acct["provider"])
        return _connector_class(acct["provider"])(self.session(account_id), cfg)

    # -- disconnect ---------------------------------------------------------------------
    async def disconnect(self, account_id: str) -> dict:
        acct = self.account(account_id)
        revoked, note = False, self.config.spec(acct["provider"]).revoke_note
        refresh = await asyncio.to_thread(self.secrets.get, f"refresh:{account_id}")
        try:
            if refresh:
                cfg = self.config.require(acct["provider"])
                conn = _connector_class(acct["provider"])(self.session(account_id), cfg)
                revoked = await conn.revoke(refresh)
        except Exception as e:
            logger.info("Revoking %s at the provider failed: %s", acct["provider"], type(e).__name__)
            pass
        if not revoked and not note:
            note = ("The provider could not be reached to revoke the connection. The tokens were deleted from this device; "
                    "you can also remove the app in your account's security settings.")
        await asyncio.to_thread(self.secrets.delete, f"refresh:{account_id}")
        self._access.pop(account_id, None)
        self._save_accounts([a for a in self.accounts() if a["id"] != account_id])
        return {"revoked": revoked, "note": note if not revoked else ""}
