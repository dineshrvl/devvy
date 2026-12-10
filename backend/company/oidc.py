"""OpenID Connect sign-in: authorization code flow with PKCE (RFC 7636), for any standard provider
(Google Workspace, Microsoft Entra ID, Okta, Keycloak, Authentik...).

1. /api/company/auth/login makes a state, a nonce and a PKCE verifier, keeps them server-side for ten
   minutes, puts the state in a short cookie of this browser, and sends the browser to the provider.
2. The provider sends it back to /api/company/auth/callback with a code. The state must match both
   the cookie and a pending sign-in (no login CSRF); the code is exchanged at the token endpoint with
   the verifier (and the client secret when there is one).
3. The ID token is checked here: signature against the provider's published keys (RS256, ES256),
   issuer, audience, expiry, issue time, nonce. Only then is anyone signed in.

The provider's discovery document and keys are cached for an hour; an unknown key id fetches the keys
again once (key rotation).
"""
from __future__ import annotations

import base64
import hashlib
import json
import secrets
import time
from typing import Any, Dict, List, Optional
from urllib.parse import urlencode

import httpx
from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec, padding, rsa
from cryptography.hazmat.primitives.asymmetric.utils import encode_dss_signature

from .config import Config

CACHE_S = 3600
LEEWAY_S = 60
ALGS = ("RS256", "ES256")


class OidcError(Exception):
    pass


def b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def unb64url(s: str) -> bytes:
    return base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))


def pkce_pair() -> tuple:
    verifier = b64url(secrets.token_bytes(48))
    return verifier, b64url(hashlib.sha256(verifier.encode("ascii")).digest())


class Provider:
    def __init__(self, cfg: Config, transport: Optional[httpx.AsyncBaseTransport] = None, clock=time.time):
        self.cfg = cfg
        self.transport = transport
        self.clock = clock
        self._meta: Optional[Dict[str, Any]] = None
        self._meta_at = 0.0
        self._keys: Dict[str, Any] = {}
        self._keys_at = 0.0

    def _client(self) -> httpx.AsyncClient:
        return httpx.AsyncClient(timeout=15, follow_redirects=False, transport=self.transport)

    async def metadata(self) -> Dict[str, Any]:
        if self._meta and self.clock() - self._meta_at < CACHE_S:
            return self._meta
        async with self._client() as c:
            r = await c.get(f"{self.cfg.issuer}/.well-known/openid-configuration")
        if r.status_code != 200:
            raise OidcError(f"The identity provider's discovery document answered {r.status_code}.")
        meta = r.json()
        if meta.get("issuer", "").rstrip("/") != self.cfg.issuer:
            raise OidcError("The identity provider's discovery document names another issuer.")
        for k in ("authorization_endpoint", "token_endpoint", "jwks_uri"):
            if not str(meta.get(k, "")).startswith(("https://", "http://localhost", "http://127.0.0.1")):
                raise OidcError(f"The discovery document has no usable {k}.")
        self._meta, self._meta_at = meta, self.clock()
        return meta

    async def authorize_url(self, state: str, nonce: str, challenge: str) -> str:
        meta = await self.metadata()
        q = {"response_type": "code", "client_id": self.cfg.client_id, "redirect_uri": self.cfg.redirect_uri,
             "scope": self.cfg.scopes, "state": state, "nonce": nonce, "code_challenge": challenge,
             "code_challenge_method": "S256"}
        sep = "&" if "?" in meta["authorization_endpoint"] else "?"
        return meta["authorization_endpoint"] + sep + urlencode(q)

    async def exchange(self, code: str, verifier: str) -> Dict[str, Any]:
        meta = await self.metadata()
        form = {"grant_type": "authorization_code", "code": code, "redirect_uri": self.cfg.redirect_uri,
                "client_id": self.cfg.client_id, "code_verifier": verifier}
        if self.cfg.client_secret:
            form["client_secret"] = self.cfg.client_secret
        async with self._client() as c:
            r = await c.post(meta["token_endpoint"], data=form, headers={"Accept": "application/json"})
        try:
            body = r.json()
        except ValueError:
            body = {}
        if r.status_code != 200 or not isinstance(body.get("id_token"), str):
            raise OidcError(f"The identity provider refused the sign-in ({body.get('error') or r.status_code}).")
        return body

    async def _jwks(self, force: bool = False) -> Dict[str, Any]:
        if not force and self._keys and self.clock() - self._keys_at < CACHE_S:
            return self._keys
        meta = await self.metadata()
        async with self._client() as c:
            r = await c.get(meta["jwks_uri"])
        if r.status_code != 200:
            raise OidcError("Could not read the identity provider's signing keys.")
        self._keys = {k.get("kid", ""): k for k in r.json().get("keys", []) if isinstance(k, dict)}
        self._keys_at = self.clock()
        return self._keys

    async def verify(self, id_token: str, nonce: str) -> Dict[str, Any]:
        try:
            h64, p64, s64 = id_token.split(".")
            header = json.loads(unb64url(h64))
            claims = json.loads(unb64url(p64))
            sig = unb64url(s64)
        except (ValueError, TypeError):
            raise OidcError("The ID token is malformed.")
        alg = header.get("alg")
        if alg not in ALGS:
            raise OidcError(f"ID tokens signed with {alg} are not accepted.")
        keys = await self._jwks()
        jwk = keys.get(header.get("kid", ""))
        if jwk is None:
            jwk = (await self._jwks(force=True)).get(header.get("kid", ""))
        if jwk is None:
            raise OidcError("The ID token was signed with an unknown key.")
        if not _check_sig(jwk, alg, f"{h64}.{p64}".encode("ascii"), sig):
            raise OidcError("The ID token's signature is not valid.")
        now = self.clock()
        if str(claims.get("iss", "")).rstrip("/") != self.cfg.issuer:
            raise OidcError("The ID token comes from another issuer.")
        aud = claims.get("aud")
        if (aud if isinstance(aud, list) else [aud]).count(self.cfg.client_id) == 0:
            raise OidcError("The ID token is for another application.")
        if isinstance(aud, list) and len(aud) > 1 and claims.get("azp") not in (None, self.cfg.client_id):
            raise OidcError("The ID token is for another application.")
        if not isinstance(claims.get("exp"), (int, float)) or claims["exp"] + LEEWAY_S < now:
            raise OidcError("The ID token has expired.")
        if isinstance(claims.get("iat"), (int, float)) and claims["iat"] - LEEWAY_S > now:
            raise OidcError("The ID token was issued in the future.")
        if not secrets.compare_digest(str(claims.get("nonce", "")), nonce):
            raise OidcError("The ID token's nonce does not match this sign-in.")
        if not claims.get("sub"):
            raise OidcError("The ID token names no user.")
        return claims


def _check_sig(jwk: Dict[str, Any], alg: str, data: bytes, sig: bytes) -> bool:
    try:
        if alg == "RS256":
            if jwk.get("kty") != "RSA":
                return False
            pub = rsa.RSAPublicNumbers(int.from_bytes(unb64url(jwk["e"]), "big"), int.from_bytes(unb64url(jwk["n"]), "big")).public_key()
            pub.verify(sig, data, padding.PKCS1v15(), hashes.SHA256())
            return True
        if alg == "ES256":
            if jwk.get("kty") != "EC" or jwk.get("crv") != "P-256" or len(sig) != 64:
                return False
            pub = ec.EllipticCurvePublicNumbers(int.from_bytes(unb64url(jwk["x"]), "big"), int.from_bytes(unb64url(jwk["y"]), "big"), ec.SECP256R1()).public_key()
            pub.verify(encode_dss_signature(int.from_bytes(sig[:32], "big"), int.from_bytes(sig[32:], "big")), data, ec.ECDSA(hashes.SHA256()))
            return True
    except (InvalidSignature, KeyError, ValueError):
        return False
    return False


def identity(claims: Dict[str, Any], groups_claim: str) -> Dict[str, Any]:
    """Who signed in, from the checked claims: subject, e-mail, name, groups."""
    if claims.get("email_verified") is False:
        raise OidcError("Your e-mail address is not verified with the identity provider.")
    raw = claims.get(groups_claim) or []
    groups: List[str] = [str(g) for g in (raw if isinstance(raw, list) else [raw])][:500]
    if claims.get("hd"):  # Google Workspace: the domain, usable in roles.json as a group
        groups.append(f"domain:{claims['hd']}")
    email = str(claims.get("email") or claims.get("preferred_username") or claims.get("upn") or "")
    return {"subject": f"{claims['iss']}|{claims['sub']}", "email": email.lower(), "name": str(claims.get("name") or email),
            "groups": groups}
