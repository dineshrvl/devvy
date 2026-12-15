"""Where secrets (refresh tokens, client secrets, secret variables, database passwords) are kept.

One vault, one keychain item:

- Every secret is kept in a file encrypted with Fernet (`vault.enc` in the store's own directory).
- The key of that file is a random value kept in ONE system keychain item (service "Devvy Studio",
  account "vault-key"), shared by every store of the engine (cloud connections, secret variables,
  database passwords).

Why: macOS ties a keychain item's access list to the code signature of the app that made it. The
engine is not notarised, so each release has a new signature and macOS asks again, once per item,
after every update. With one item there is at most one prompt per update; on macOS that item is
kept by Apple's `security` tool (MacSecurityKeychain), whose signature never changes, so after one
last prompt updates ask nothing at all. Windows Credential Manager and the Secret Service on Linux do not ask, and
get the same layout.

The keychain is never touched while the engine starts: the key is read on first use, then kept in
memory for the life of the process. Every keychain call runs on a thread of its own, one at a time,
and the same question is never asked twice at once (single flight). A caller waits at most
`TIMEOUT` seconds (`LOOP_WAIT` on the event loop's thread), then gets `KeychainWaiting`, an HTTP 503
with a plain message, while the question stays on screen; the next request picks up its answer.
After a refusal (`KeychainDenied`), nothing is asked again until `retry()` (the app's "Try again").

Older versions kept one keychain item per secret (split into parts of 1000 characters), and an
encrypted `secrets.enc` whose key was an item of its own. Those are moved into the vault the first
time each is needed, read once, then deleted. A refusal is remembered for the run and not asked
again in a loop.

If there is no usable keychain at all: memory only. Nothing is written to disk in plain text; the
user signs in again after a restart, and the app says so.

Secrets are never logged and never returned by any route.
"""
from __future__ import annotations

import asyncio
import json
import logging
import os
import subprocess
import sys
import threading
from concurrent.futures import Future, TimeoutError as FutureTimeout
from pathlib import Path
from typing import Any, Callable, Dict, Iterable, List, Optional, Set, Tuple

from fastapi import HTTPException

from .paths import connect_dir, write_private

logger = logging.getLogger(__name__)

SERVICE = "Devvy Studio Connections"
VAULT_SERVICE = "Devvy Studio"
VAULT_ACCOUNT = "vault-key"
CHUNK = 1000                  # characters per entry in the old one-item-per-secret layout
_FILE_KEY = "__file-key__"    # the old per-service key of secrets.enc
_LEGACY_FILE = "secrets.enc"
_FILE_NAME = "vault.enc"

TIMEOUT = 60.0                # seconds a request waits for the keychain (a person answering a prompt)
LOOP_WAIT = 2.0               # ... when called on the event loop's thread, which must not stall

WAITING = ("Waiting for permission to read the keychain — answer the macOS prompt "
           "(choose Always Allow), then try again.")
DENIED = ("Devvy could not read its key from the system keychain: access was refused or the keychain "
          "is locked. Press Try again and choose Always Allow when the system asks.")
LEGACY_DENIED = ("A secret saved by an earlier version could not be read from the system keychain "
                 "(access was refused). Press Try again and choose Always Allow when the system asks.")


class KeychainError(HTTPException):
    """The keychain did not answer (yet). Routes answer 503 with a plain message."""
    state = "denied"

    def __init__(self, message: str):
        super().__init__(503, message, headers={"X-Devvy-Keychain": self.state, "Retry-After": "5"})
        self.message = message


class KeychainWaiting(KeychainError):
    state = "waiting"


class KeychainDenied(KeychainError):
    state = "denied"


def _default_backend():
    try:
        import keyring
        from keyring.backends import fail
        kr = keyring.get_keyring()
        if isinstance(kr, fail.Keyring) or getattr(kr, "priority", 1) <= 0:
            return None
        if sys.platform == "darwin" and type(kr).__module__.startswith("keyring.backends.macOS") \
                and os.path.exists(SECURITY_BIN):
            return MacSecurityKeychain(kr)
        return kr
    except Exception:
        return None


SECURITY_BIN = "/usr/bin/security"
# The vault key as kept by Apple's `security` tool. Its access list names that tool, whose signature never
# changes, so reading it again after an update asks nothing. No spaces: `security -i` splits on them.
CLI_SERVICE = "devvy-studio-vault"
CLI_ACCOUNT = "key"
_NOT_FOUND = 44          # errSecItemNotFound, as `security` exits


class MacSecurityKeychain:
    """macOS: the vault key goes through /usr/bin/security; everything else through the keyring backend.

    An item made by the engine itself trusts only that build of the engine. Each update is a new,
    unnotarised build, so macOS asked again after every update even with one item. An item made by
    `security` trusts `security`, which Apple signs and which never changes: after it is made, reading the
    key asks nothing, update after update. The first read moves the key over from the engine's old item
    (one last prompt, answered once); that old item is left in place, as deleting it could ask again.
    Older per-secret items still go through the keyring backend, as before.
    """

    def __init__(self, inner, bin_path: Optional[str] = None):
        self.inner = inner
        self.bin = bin_path or SECURITY_BIN
        self.priority = getattr(inner, "priority", 1)

    def _cli_get(self) -> Optional[str]:
        r = subprocess.run([self.bin, "find-generic-password", "-s", CLI_SERVICE, "-a", CLI_ACCOUNT, "-w"],
                           capture_output=True, text=True)
        if r.returncode == 0:
            return r.stdout.rstrip("\n") or None
        if r.returncode == _NOT_FOUND:
            return None
        raise RuntimeError(f"security exited {r.returncode}")

    def _cli_set(self, value: str) -> None:
        if not value or any(c.isspace() or c in "\"'\\" for c in value):
            raise ValueError("The vault key has an unexpected form.")
        # Through stdin (security -i), so the key never shows in the process list. -U updates an item made here.
        cmd = f"add-generic-password -U -s {CLI_SERVICE} -a {CLI_ACCOUNT} -l Devvy-Studio -w {value}\n"
        r = subprocess.run([self.bin, "-i"], input=cmd, capture_output=True, text=True)
        if r.returncode != 0:
            raise RuntimeError(f"security exited {r.returncode}")

    def get_password(self, service: str, account: str) -> Optional[str]:
        if (service, account) != (VAULT_SERVICE, VAULT_ACCOUNT):
            return self.inner.get_password(service, account)
        value = self._cli_get()
        if value:
            return value
        old = self.inner.get_password(service, account)     # the engine's own item: asks once, for the last time
        if old:
            try:
                self._cli_set(old)
            except Exception as e:   # keep working with the old item; the move is tried again next run
                logger.warning("Could not move Devvy's key to the security tool (%s).", type(e).__name__)
        return old

    def set_password(self, service: str, account: str, value: str) -> None:
        if (service, account) != (VAULT_SERVICE, VAULT_ACCOUNT):
            return self.inner.set_password(service, account, value)
        self._cli_set(value)

    def delete_password(self, service: str, account: str) -> None:
        return self.inner.delete_password(service, account)


def _on_event_loop() -> bool:
    try:
        asyncio.get_running_loop()
        return True
    except RuntimeError:
        return False


class _Vault:
    """The one keychain item, and the only door to the keychain: one call at a time, never twice at once."""

    def __init__(self, backend):
        self.kr = backend
        self._lock = threading.RLock()
        self._serial = threading.Lock()          # one keychain call at a time (one prompt at a time)
        self._ops: Dict[str, Future] = {}
        self._loaded = False
        self._key: Optional[str] = None
        self.error: Optional[str] = None          # refused or failed; cleared by retry()
        self.generation = 0                       # bumped by retry(): stores forget what was refused

    # -- running keychain calls ----------------------------------------------------------
    def run(self, op: str, fn: Callable[[], Any]) -> Any:
        """Run fn on a keychain thread and wait for it (TIMEOUT, or LOOP_WAIT on the event loop).

        A second caller of the same op joins the one under way instead of asking again."""
        with self._lock:
            fut = self._ops.get(op)
            if fut is None:
                fut = Future()
                self._ops[op] = fut

                def work(fut=fut, op=op):
                    try:
                        with self._serial:
                            result = fn()
                    except BaseException as e:   # noqa: BLE001 - handed to the waiters
                        with self._lock:
                            self._ops.pop(op, None)
                        fut.set_exception(e)
                    else:
                        with self._lock:
                            self._ops.pop(op, None)
                        fut.set_result(result)
                threading.Thread(target=work, name="devvy-keychain", daemon=True).start()
        wait = min(TIMEOUT, LOOP_WAIT) if _on_event_loop() else TIMEOUT
        try:
            return fut.result(timeout=wait)
        except FutureTimeout:
            raise KeychainWaiting(WAITING) from None

    def pending(self, op: str) -> bool:
        with self._lock:
            return op in self._ops

    # -- the vault key -------------------------------------------------------------------
    def _load_now(self) -> None:
        """On the keychain thread: read the key once."""
        if self._loaded or self.error:
            return
        try:
            value = self.kr.get_password(VAULT_SERVICE, VAULT_ACCOUNT)
        except Exception as e:
            logger.warning("The system keychain did not give Devvy its key (%s).", type(e).__name__)
            with self._lock:
                self.error = DENIED
            return
        with self._lock:
            self._key, self._loaded = (value or None), True

    def _create_now(self) -> None:
        """On the keychain thread: make the key (a new item; no prompt) when there is none."""
        self._load_now()
        if self._key or self.error:
            return
        from cryptography.fernet import Fernet
        value = Fernet.generate_key().decode()
        try:
            self.kr.set_password(VAULT_SERVICE, VAULT_ACCOUNT, value)
        except Exception as e:
            logger.warning("The system keychain did not keep Devvy's key (%s).", type(e).__name__)
            with self._lock:
                self.error = DENIED
            return
        with self._lock:
            self._key = value

    def key(self, create: bool) -> Optional[str]:
        """The vault key, read once per process. Raises KeychainWaiting / KeychainDenied."""
        for _ in range(2):          # a second round when we joined a read but need the key made
            with self._lock:
                if self.error:
                    raise KeychainDenied(self.error)
                if self._key or (self._loaded and not create):
                    return self._key
            self.run("vault-key", self._create_now if create else self._load_now)
        with self._lock:
            if self.error:
                raise KeychainDenied(self.error)
            return self._key

    def key_now(self) -> Optional[str]:
        """On the keychain thread (inside run): the key, made if needed."""
        self._create_now()
        return self._key

    @property
    def state(self) -> str:
        with self._lock:
            if self.error:
                return "denied"
            if self.pending("vault-key"):
                return "waiting"
            return "ready" if self._loaded or self._key else "unknown"

    def retry(self) -> None:
        with self._lock:
            self.error = None
            if not self._key:
                self._loaded = False
            self.generation += 1


_vaults_lock = threading.Lock()
_vaults: Dict[Any, Tuple[Any, Optional[_Vault]]] = {}


def _vault_for(backend) -> Optional[_Vault]:
    """One vault per keychain: every store of the engine shares the key (and its one prompt)."""
    if backend is None:
        return None
    with _vaults_lock:
        if isinstance(backend, str):          # "default": the system keychain
            entry = _vaults.get("default")
            if entry is None:
                kr = _default_backend()
                entry = _vaults["default"] = (kr, _Vault(kr) if kr is not None else None)
            return entry[1]
        entry = _vaults.get(id(backend))
        if entry is None or entry[0] is not backend:
            entry = _vaults[id(backend)] = (backend, _Vault(backend))
        return entry[1]


def _empty() -> Dict[str, Any]:
    return {"secrets": {}, "checked": []}


class SecretStore:
    def __init__(self, backend="default", directory: Optional[Path] = None, service: str = SERVICE):
        self._backend = backend
        self._vault_obj: Optional[_Vault] = None
        self._resolved = False
        self._dir = directory
        self._service = service
        self._memory: Dict[str, str] = {}
        self._lock = threading.RLock()
        # What was looked up in the old layout this run (reset by retry()).
        self._gen = -1
        self._probed: Set[str] = set()
        self._denied: Set[str] = set()
        self._legacy_file_done = False
        self._legacy_file_denied = False
        self._unreadable = False

    # -- what the UI is told ------------------------------------------------------------
    def _vault(self) -> Optional[_Vault]:
        if not self._resolved:
            self._vault_obj = _vault_for(self._backend)
            self._resolved = True
        v = self._vault_obj
        if v is not None and v.generation != self._gen:
            with self._lock:
                self._gen = v.generation
                self._denied.clear()
                self._probed.clear()
                self._legacy_file_done = self._legacy_file_denied = False
        return v

    @property
    def kind(self) -> str:
        v = self._vault()
        return "memory" if v is None or v.error else "encrypted-file"

    @property
    def persistent(self) -> bool:
        v = self._vault()
        return v is not None and not v.error

    @property
    def keychain(self) -> str:
        """'none' (no keychain), 'unknown' (not asked yet), 'waiting', 'ready' or 'denied'."""
        v = self._vault()
        if v is None:
            return "none"
        if self._denied or self._legacy_file_denied:
            return "denied"
        return v.state

    @property
    def message(self) -> str:
        state = self.keychain
        if state == "waiting":
            return WAITING
        if state == "denied":
            v = self._vault()
            return (v.error if v and v.error else LEGACY_DENIED)
        return ""

    def status(self) -> Dict[str, Any]:
        return {"kind": self.kind, "persistent": self.persistent, "keychain": self.keychain, "message": self.message}

    def retry(self) -> Dict[str, Any]:
        """The app's "Try again": forget refusals and ask the keychain again (once)."""
        v = self._vault()
        if v is not None:
            v.retry()
            self._vault()
            try:
                v.key(create=False)
            except KeychainWaiting:
                pass
            except KeychainDenied:
                pass
        return self.status()

    # -- the vault file -----------------------------------------------------------------
    def _base(self) -> Path:
        return self._dir or connect_dir()

    def _path(self) -> Path:
        return self._base() / _FILE_NAME

    def _legacy_path(self) -> Path:
        return self._base() / _LEGACY_FILE

    def _on_disk(self) -> bool:
        return self._path().exists() or self._legacy_path().exists()

    def _read(self, key: Optional[str]) -> Dict[str, Any]:
        p = self._path()
        if not p.exists():
            return _empty()
        if not key:
            logger.warning("The key of the encrypted secrets file is missing from the keychain; its secrets must be entered again.")
            self._unreadable = True
            return _empty()
        try:
            from cryptography.fernet import Fernet
            raw = json.loads(Fernet(key.encode()).decrypt(p.read_bytes()).decode())
            data = _empty()
            if isinstance(raw.get("secrets"), dict):
                data["secrets"] = {str(k): str(v) for k, v in raw["secrets"].items()}
            if isinstance(raw.get("checked"), list):
                data["checked"] = [str(k) for k in raw["checked"]]
            self._unreadable = False
            return data
        except Exception:
            logger.warning("The encrypted secrets file could not be read; its secrets must be entered again.")
            self._unreadable = True
            return _empty()

    def _write(self, key: str, data: Dict[str, Any]) -> None:
        p = self._path()
        if self._unreadable and p.exists():
            p.replace(p.with_name(_FILE_NAME + ".unreadable"))   # keep it rather than overwrite it
            self._unreadable = False
        if not data["secrets"]:
            if p.exists():
                p.unlink()
            return
        from cryptography.fernet import Fernet
        p.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        body = {"secrets": data["secrets"], "checked": sorted(set(data["checked"]))}
        write_private(p, Fernet(key.encode()).encrypt(json.dumps(body).encode()))

    def _merge(self, key: str, found: Dict[str, str], checked: Iterable[str]) -> None:
        """Add secrets found in the old layout (never over a newer value), under the store's lock."""
        with self._lock:
            data = self._read(key)
            for k, val in found.items():
                data["secrets"].setdefault(k, val)
            data["checked"] = sorted(set(data["checked"]) | set(checked) | set(found))
            self._write(key, data)

    # -- the old layout (moved in once, then deleted) ------------------------------------
    def _migrate_file_now(self, v: _Vault) -> None:
        """On the keychain thread: move the old secrets.enc into the vault."""
        p = self._legacy_path()
        if self._legacy_file_done or not p.exists():
            self._legacy_file_done = True
            return
        try:
            old = v.kr.get_password(self._service, _FILE_KEY)
        except Exception:
            logger.warning("The key of an older encrypted secrets file was not given by the keychain.")
            self._legacy_file_done = self._legacy_file_denied = True
            return
        found: Dict[str, str] = {}
        if old:
            try:
                from cryptography.fernet import Fernet
                raw = json.loads(Fernet(old.encode()).decrypt(p.read_bytes()).decode())
                found = {str(k): str(val) for k, val in raw.items()} if isinstance(raw, dict) else {}
            except Exception:
                logger.warning("An older encrypted secrets file could not be read; its secrets must be entered again.")
        key = v.key_now()
        if key is None:
            self._legacy_file_done = self._legacy_file_denied = True
            return
        self._merge(key, found, ())
        try:
            p.unlink()
        except OSError:
            pass
        self._kdel(v, _FILE_KEY)
        self._legacy_file_done = True

    def _kdel(self, v: _Vault, name: str) -> None:
        if isinstance(v.kr, MacSecurityKeychain):
            return  # macOS can ask for the password to delete an old item: leave it; it is never read again
        try:
            v.kr.delete_password(self._service, name)
        except Exception:
            pass  # already gone, or not ours to delete any more

    def _migrate_keys_now(self, v: _Vault, keys: List[str]) -> None:
        """On the keychain thread: read each old item once, keep it in the vault, then delete it."""
        found: Dict[str, str] = {}
        checked: List[str] = []
        delete: List[Tuple[str, int]] = []
        for k in keys:
            if k in self._probed or k in self._denied:
                continue
            try:
                head = v.kr.get_password(self._service, k)
            except Exception:
                self._denied.add(k)
                continue
            if head is None:
                checked.append(k)
                continue
            if head.startswith("parts:"):
                try:
                    n = int(head[6:] or 0)
                except ValueError:
                    n = 0
                parts: List[Optional[str]] = []
                refused = False
                for i in range(n):
                    try:
                        parts.append(v.kr.get_password(self._service, f"{k}#{i}"))
                    except Exception:
                        refused = True
                        break
                if refused:
                    self._denied.add(k)
                    continue
                if all(p is not None for p in parts):
                    found[k] = "".join(parts)  # type: ignore[arg-type]
                delete.append((k, n))
            else:
                found[k] = head[4:] if head.startswith("val:") else head
                delete.append((k, 0))
            checked.append(k)
        if found:
            key = v.key_now()
            if key is None:                       # the vault cannot be written: leave the old items
                self._denied.update(found)
                return
            self._merge(key, found, checked)
        elif checked and v._key:
            self._merge(v._key, {}, checked)      # remember what was looked up, if there is a vault
        self._probed.update(checked)
        for k, n in delete:                       # only once they are safe in the vault
            for i in range(n):
                self._kdel(v, f"{k}#{i}")
            self._kdel(v, k)

    def _prepare(self, v: _Vault, create: bool) -> Optional[str]:
        """The vault key, with the old secrets.enc moved in. Raises KeychainWaiting / KeychainDenied."""
        key = v.key(create=create)
        if not self._legacy_file_done and self._legacy_path().exists():
            v.run(f"legacy-file:{self._service}:{self._base()}", lambda: self._migrate_file_now(v))
            key = v.key(create=False)
        self._legacy_file_done = True
        return key

    def migrate(self, keys: Iterable[str]) -> None:
        """Move these secrets from the old layout in one pass (each old item is read once)."""
        v = self._vault()
        if v is None:
            return
        key = self._prepare(v, create=False)
        with self._lock:
            have = self._read(key) if key else _empty()
        todo = sorted({k for k in keys if k not in have["secrets"] and k not in have["checked"]
                       and k not in self._probed and k not in self._denied})
        if todo:
            v.run(f"legacy:{self._service}:{self._base()}:{','.join(todo)}", lambda: self._migrate_keys_now(v, todo))

    # -- public -------------------------------------------------------------------------
    def get(self, key: str) -> Optional[str]:
        with self._lock:
            if key in self._memory:
                return self._memory[key]
        v = self._vault()
        if v is None:
            return None
        try:
            k = self._prepare(v, create=False)
        except KeychainDenied:
            if self._on_disk():
                raise
            return None                          # nothing kept yet, so nothing is lost
        with self._lock:
            data = self._read(k) if k else _empty()
        if key in data["secrets"]:
            return data["secrets"][key]
        if key not in data["checked"] and key not in self._probed:
            self.migrate([key])
            if key in self._denied:
                raise KeychainDenied(LEGACY_DENIED)
            k = v.key(create=False)
            with self._lock:
                data = self._read(k) if k else _empty()
            if key in data["secrets"]:
                return data["secrets"][key]
        if self._legacy_file_denied:
            raise KeychainDenied(LEGACY_DENIED)
        return None

    def set(self, key: str, value: str) -> str:
        """Store a secret. Returns where it went: 'encrypted-file' or 'memory'."""
        v = self._vault()
        if v is None:
            with self._lock:
                self._memory[key] = value
            return "memory"
        try:
            k = self._prepare(v, create=True)
        except KeychainDenied:
            logger.warning("No secure storage is available; the secret is kept in memory for this session only.")
            with self._lock:
                self._memory[key] = value
            return "memory"
        try:
            self.migrate([key])                  # removes an old item of the same name, if any
        except KeychainError:
            pass                                 # the new value wins; the old item is moved in later, never over it
        with self._lock:
            data = self._read(k)
            data["secrets"][key] = value
            data["checked"].append(key)
            self._write(k, data)  # type: ignore[arg-type]
            self._memory.pop(key, None)
        self._probed.add(key)
        return "encrypted-file"

    def delete(self, key: str) -> None:
        with self._lock:
            self._memory.pop(key, None)
        v = self._vault()
        if v is None:
            return
        try:
            k = self._prepare(v, create=False)
        except KeychainDenied:
            return
        try:
            self.migrate([key])                  # so the old item is deleted too
        except KeychainError:
            pass
        if not k:
            k = v.key(create=False)
        if not k:
            return
        with self._lock:
            data = self._read(k)
            if key in data["secrets"]:
                del data["secrets"][key]
                self._write(k, data)
