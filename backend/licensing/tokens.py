"""Signed tokens (Ed25519). The app ships only public keys, so tokens cannot be forged."""
import base64
import json
import os
from pathlib import Path
from typing import Dict, Optional

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey, Ed25519PublicKey

_CONTEXT = b"devvy-studio-license-v1."
_KEYS_FILE = Path(__file__).with_name("public_keys.json")


class TokenError(Exception):
    """The token is malformed, signed by an unknown key, or has been altered."""


def b64u(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def unb64u(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def generate_keypair() -> tuple[str, str]:
    """Return (private, public) as base64url raw 32-byte keys."""
    priv = Ed25519PrivateKey.generate()
    raw_priv = priv.private_bytes(serialization.Encoding.Raw, serialization.PrivateFormat.Raw, serialization.NoEncryption())
    raw_pub = priv.public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw)
    return b64u(raw_priv), b64u(raw_pub)


def public_keys_file() -> Dict[str, str]:
    """The keys shipped with every build (licensing/public_keys.json)."""
    if not _KEYS_FILE.exists():
        return {}
    return json.loads(_KEYS_FILE.read_text(encoding="utf-8")).get("keys", {})


def public_keys() -> Dict[str, str]:
    """Key id -> public key. Several ids allow the signing key to be rotated. The licence server
    also trusts its own key (DEVVY_LICENSE_SELF_PUBLIC, set by licensing/selfkeys.py)."""
    keys = public_keys_file()
    kid, _, pub = os.environ.get("DEVVY_LICENSE_SELF_PUBLIC", "").partition(":")
    if kid and pub and kid not in keys:
        keys = {**keys, kid: pub}
    return keys


def sign(payload: dict, private_key_b64: str, kid: str) -> str:
    body = json.dumps({**payload, "kid": kid}, separators=(",", ":"), sort_keys=True).encode("utf-8")
    key = Ed25519PrivateKey.from_private_bytes(unb64u(private_key_b64))
    return f"{b64u(body)}.{b64u(key.sign(_CONTEXT + body))}"


def verify(token: str, keys: Optional[Dict[str, str]] = None) -> dict:
    """Return the payload if the signature is valid. Raises TokenError otherwise."""
    keys = public_keys() if keys is None else keys
    try:
        body_b64, sig_b64 = token.strip().split(".")
        body = unb64u(body_b64)
        payload = json.loads(body)
        sig = unb64u(sig_b64)
    except Exception as e:  # malformed in any way
        raise TokenError("This is not a valid Devvy licence token.") from e
    if not isinstance(payload, dict):
        raise TokenError("This is not a valid Devvy licence token.")
    pub = keys.get(str(payload.get("kid", "")))
    if not pub:
        raise TokenError("This licence was signed with a key this version does not know. Update Devvy Studio.")
    try:
        Ed25519PublicKey.from_public_bytes(unb64u(pub)).verify(sig, _CONTEXT + body)
    except (InvalidSignature, ValueError) as e:
        raise TokenError("This licence has been altered or is not genuine.") from e
    return payload
