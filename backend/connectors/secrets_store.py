"""Where secrets (refresh tokens, client secrets) are kept: the operating system keychain.

Order of preference:
1. The OS keychain through `keyring`, one entry per secret (split into parts when the keychain
   limits the size of an entry, as Windows Credential Manager does).
2. If the keychain refuses the secret itself but works for small values: a file encrypted with a
   key that is kept in the keychain.
3. If there is no usable keychain at all: memory only. Nothing is written to disk in plain text;
   the user signs in again after a restart, and the app says so.

Secrets are never logged and never returned by any route.
"""
from __future__ import annotations

import json
import logging
import threading
from pathlib import Path
from typing import Dict, Optional

from .paths import connect_dir, write_private

logger = logging.getLogger(__name__)

SERVICE = "Devvy Studio Connections"
CHUNK = 1000          # characters per keychain entry; Windows allows about 1280
_FILE_KEY = "__file-key__"
_FILE_NAME = "secrets.enc"


def _default_backend():
    try:
        import keyring
        from keyring.backends import fail
        kr = keyring.get_keyring()
        if isinstance(kr, fail.Keyring) or getattr(kr, "priority", 1) <= 0:
            return None
        return kr
    except Exception:
        return None


class SecretStore:
    def __init__(self, backend="default", directory: Optional[Path] = None, service: str = SERVICE):
        self._kr = _default_backend() if backend == "default" else backend
        self._dir = directory
        self._service = service
        self._memory: Dict[str, str] = {}
        self._lock = threading.RLock()
        self._file_mode = False

    # -- what the UI is told ------------------------------------------------------------
    @property
    def kind(self) -> str:
        if self._kr is None:
            return "memory"
        return "encrypted-file" if self._file_mode or self._file_path().exists() else "keychain"

    @property
    def persistent(self) -> bool:
        return self._kr is not None

    @property
    def directory(self) -> Optional[Path]:
        """The folder for this store's own files (the encrypted file), if one was given."""
        return self._dir

    # -- keychain entries ---------------------------------------------------------------
    def _kget(self, name: str) -> Optional[str]:
        return self._kr.get_password(self._service, name)

    def _kset(self, name: str, value: str) -> None:
        self._kr.set_password(self._service, name, value)

    def _kdel(self, name: str) -> None:
        try:
            self._kr.delete_password(self._service, name)
        except Exception:
            pass  # already gone

    def _chunks_delete(self, key: str) -> None:
        head = None
        try:
            head = self._kget(key)
        except Exception:
            pass
        if head and head.startswith("parts:"):
            for i in range(int(head[6:] or 0)):
                self._kdel(f"{key}#{i}")
        self._kdel(key)

    # -- encrypted file fallback --------------------------------------------------------
    def _file_path(self) -> Path:
        return (self._dir or connect_dir()) / _FILE_NAME

    def _fernet(self, create: bool):
        from cryptography.fernet import Fernet
        key = self._kget(_FILE_KEY)
        if not key:
            if not create:
                return None
            key = Fernet.generate_key().decode()
            self._kset(_FILE_KEY, key)
        return Fernet(key.encode())

    def _file_load(self) -> Dict[str, str]:
        p = self._file_path()
        if not p.exists():
            return {}
        try:
            f = self._fernet(False)
            return json.loads(f.decrypt(p.read_bytes()).decode()) if f else {}
        except Exception:
            logger.warning("The encrypted secrets file could not be read; accounts in it must be connected again.")
            return {}

    def _file_save(self, data: Dict[str, str]) -> None:
        p = self._file_path()
        if not data:
            if p.exists():
                p.unlink()
            return
        write_private(p, self._fernet(True).encrypt(json.dumps(data).encode()))

    # -- public -------------------------------------------------------------------------
    def get(self, key: str) -> Optional[str]:
        with self._lock:
            if key in self._memory:
                return self._memory[key]
            if self._kr is None:
                return None
            try:
                head = self._kget(key)
                if head is not None:
                    if head.startswith("parts:"):
                        parts = [self._kget(f"{key}#{i}") for i in range(int(head[6:]))]
                        return None if any(p is None for p in parts) else "".join(parts)
                    return head[4:] if head.startswith("val:") else head
                return self._file_load().get(key)
            except Exception:
                logger.warning("The system keychain could not be read.")
                return None

    def set(self, key: str, value: str) -> str:
        """Store a secret. Returns where it went: 'keychain', 'encrypted-file' or 'memory'."""
        with self._lock:
            if self._kr is None:
                self._memory[key] = value
                return "memory"
            try:
                self._chunks_delete(key)
                if len(value) <= CHUNK:
                    self._kset(key, "val:" + value)
                else:
                    parts = [value[i:i + CHUNK] for i in range(0, len(value), CHUNK)]
                    for i, part in enumerate(parts):
                        self._kset(f"{key}#{i}", part)
                    self._kset(key, f"parts:{len(parts)}")
                data = self._file_load()
                if key in data:
                    del data[key]
                    self._file_save(data)
                self._memory.pop(key, None)
                return "keychain"
            except Exception:
                self._chunks_delete(key)
            try:
                data = self._file_load()
                data[key] = value
                self._file_save(data)
                self._file_mode = True
                self._memory.pop(key, None)
                return "encrypted-file"
            except Exception:
                logger.warning("No secure storage is available; the secret is kept in memory for this session only.")
                self._memory[key] = value
                return "memory"

    def delete(self, key: str) -> None:
        with self._lock:
            self._memory.pop(key, None)
            if self._kr is None:
                return
            try:
                self._chunks_delete(key)
            except Exception:
                pass
            try:
                data = self._file_load()
                if key in data:
                    del data[key]
                    self._file_save(data)
            except Exception:
                pass
