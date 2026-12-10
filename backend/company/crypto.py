"""Encryption at rest for secret values, and hashing of session tokens.

Keys come from DEVVY_COMPANY_SECRET_KEY through HKDF-SHA256 (one key per purpose). Secret values are
sealed with AES-256-GCM; the associated data binds each value to its owner and name, so a stored
value cannot be moved to another user or another secret name in the database. Session ids and bearer
tokens are stored only as HMAC-SHA256 digests: a copy of the database signs nobody in.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import os

from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

VERSION = b"v1"


def derive(master: bytes, purpose: str) -> bytes:
    return HKDF(algorithm=hashes.SHA256(), length=32, salt=b"devvy-company", info=purpose.encode()).derive(master)


class Keys:
    def __init__(self, master: bytes):
        self._enc = AESGCM(derive(master, "secrets-at-rest"))
        self._mac = derive(master, "token-digest")

    def seal(self, value: str, context: str) -> str:
        nonce = os.urandom(12)
        ct = self._enc.encrypt(nonce, value.encode("utf-8"), context.encode("utf-8"))
        return base64.b64encode(VERSION + nonce + ct).decode("ascii")

    def open(self, blob: str, context: str) -> str:
        raw = base64.b64decode(blob)
        if raw[:2] != VERSION:
            raise ValueError("Unknown secret format.")
        return self._enc.decrypt(raw[2:14], raw[14:], context.encode("utf-8")).decode("utf-8")

    def digest(self, token: str) -> str:
        return hmac.new(self._mac, token.encode("utf-8"), hashlib.sha256).hexdigest()
