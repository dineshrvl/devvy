"""Secrets the licence server can make for itself, so nobody has to create or type them.

On start, the server reads (or creates once) <data dir>/server-secrets.json in its own volume:
the licence signing key, the admin token and the key that encrypts unclaimed licence keys.
Values set in the environment (license.env) win. The public half of the signing key is trusted
by this server at once, and served at /api/licensing/public-key so it can be added to
licensing/public_keys.json for the apps. Only the Razorpay keys have to come from a person.
"""
import json
import os
import secrets
from pathlib import Path

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

from . import tokens

# The website's payment buttons (public ids). license.env can override them.
DEFAULTS = {"RZP_FOUNDER_PAGE_ID": "pl_U90ut6fXpF80Ra", "RZP_COFFEE_PAGE_ID": "pl_U90bGan0lYkxY0"}


def public_of(private_b64: str) -> str:
    key = Ed25519PrivateKey.from_private_bytes(tokens.unb64u(private_b64))
    return tokens.b64u(key.public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw))


def ensure(data_dir: str) -> None:
    for k, v in DEFAULTS.items():
        os.environ.setdefault(k, v)
    f = Path(data_dir) / "server-secrets.json"
    saved = json.loads(f.read_text()) if f.exists() else {}
    if not saved:
        private, _ = tokens.generate_keypair()
        saved = {"DEVVY_LICENSE_KEY_ID": "s" + secrets.token_hex(3),  # unique, so it never clashes with a shipped id
                  "DEVVY_LICENSE_PRIVATE_KEY": private,
                 "DEVVY_LICENSE_ADMIN_TOKEN": secrets.token_urlsafe(30), "DEVVY_PAYMENTS_SECRET": secrets.token_urlsafe(36)}
        f.parent.mkdir(parents=True, exist_ok=True)
        tmp = f.with_suffix(".tmp")
        tmp.write_text(json.dumps(saved))
        os.chmod(tmp, 0o600)
        tmp.replace(f)
    if os.environ.get("DEVVY_LICENSE_PRIVATE_KEY"):  # a key from license.env goes with its own id
        os.environ.setdefault("DEVVY_LICENSE_KEY_ID", "k1")
    else:
        os.environ["DEVVY_LICENSE_PRIVATE_KEY"] = saved["DEVVY_LICENSE_PRIVATE_KEY"]
        os.environ["DEVVY_LICENSE_KEY_ID"] = saved["DEVVY_LICENSE_KEY_ID"]
    for k in ("DEVVY_LICENSE_ADMIN_TOKEN", "DEVVY_PAYMENTS_SECRET"):
        if not os.environ.get(k):
            os.environ[k] = saved[k]
    # This server trusts its own signing key; the apps learn it from public_keys.json.
    os.environ["DEVVY_LICENSE_SELF_PUBLIC"] = f'{os.environ["DEVVY_LICENSE_KEY_ID"]}:{public_of(os.environ["DEVVY_LICENSE_PRIVATE_KEY"])}'


def current_public() -> dict:
    kid, _, pub = os.environ.get("DEVVY_LICENSE_SELF_PUBLIC", "").partition(":")
    return {"kid": kid, "public_key": pub, "in_apps": tokens.public_keys_file().get(kid) == pub}
