"""Where secrets (refresh tokens, client secrets, secret variables, database passwords) are kept.

Every secret is kept in a file encrypted with Fernet, in the store's own directory. Where the key of
that file lives depends on the platform:

macOS (the default there): a key file, no keychain.
    The key is a random value in `<data dir>/keys/vault.key` (mode 0600, folder 0700), shared by every
    store of the engine (cloud connections, secret variables, database passwords). Each store keeps its
    secrets in `local-vault.enc`. The engine never calls the keychain on its own: not at start, not
    when a screen opens, not after an update. Why: macOS ties a keychain item's access list to the code
    signature of the app that made it; the engine is not notarised, so each release has a new signature
    and macOS asked for the Mac password again, once per item, after every update.

    Secrets saved by older versions are still in the keychain (the key of `vault.enc`, the key of
    `secrets.enc`, or one item per secret). Whether a store may have some is decided from its files
    alone: `vault.enc` or `secrets.enc` is there, or the names an older version would have used (the
    store's `legacy_keys`: accounts, connections, secret variables on disk) are recorded in
    `legacy.json` the first time the store runs in this mode. The store then says so ("locked-legacy")
    and waits for the person: Unlock (`unlock_legacy`: the keychain is read once, everything is
    encrypted again under the file key, and the keychain is never asked again) or Start fresh
    (`start_fresh`: the old files are kept as *.old and are not read).

Linux and Windows (and macOS with DEVVY_SECRETS_BACKEND=keychain): one keychain item.
    The key is kept in ONE system keychain item (service "Devvy Studio", account "vault-key"), and each
    store keeps its secrets in `vault.enc`. Windows Credential Manager and the Secret Service on Linux do
    not ask. On macOS (opt-in) that item is kept by Apple's `security` tool (MacSecurityKeychain), whose
    signature never changes, so after one last prompt updates ask nothing at all.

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

If there is no usable keychain (or key file) at all: memory only. Nothing is written to disk in plain
text; the user signs in again after a restart, and the app says so.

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

from .paths import connect_dir, data_dir, write_private

logger = logging.getLogger(__name__)

SERVICE = "Devvy Studio Connections"
VAULT_SERVICE = "Devvy Studio"
VAULT_ACCOUNT = "vault-key"
CHUNK = 1000                  # characters per entry in the old one-item-per-secret layout
_FILE_KEY = "__file-key__"    # the old per-service key of secrets.enc
_LEGACY_FILE = "secrets.enc"
_FILE_NAME = "vault.enc"
_LOCAL_FILE = "local-vault.enc"   # key-file mode: the vault encrypted with the key in vault.key
_LEGACY_RECORD = "legacy.json"    # key-file mode: names an older version may have kept in the keychain
KEY_FILE = "vault.key"

TIMEOUT = 60.0                # seconds a request waits for the keychain (a person answering a prompt)
LOOP_WAIT = 2.0               # ... when called on the event loop's thread, which must not stall

WAITING = ("Waiting for permission to read the keychain — answer the macOS prompt "
           "(choose Always Allow), then try again.")
DENIED = ("Devvy could not read its key from the system keychain: access was refused or the keychain "
          "is locked. Press Try again and choose Always Allow when the system asks.")
LEGACY_DENIED = ("A secret saved by an earlier version could not be read from the system keychain "
                 "(access was refused). Press Try again and choose Always Allow when the system asks.")

# Key-file mode (macOS by default): the keychain is never asked unless the person presses Unlock.
FILE_MESSAGE = "Saved secrets are encrypted on this computer; the key is in your user folder."
LEGACY_MESSAGE = ("Secrets saved by an older version are in the macOS keychain. Unlock them once "
                  "(macOS asks for your Mac password), or start fresh.")
UNLOCK_WAITING = ("Waiting for the macOS password prompt. Enter your Mac password there to unlock the "
                  "secrets saved by an older version.")
UNLOCK_DENIED = ("macOS did not give Devvy the secrets saved by an older version (the password prompt was "
                 "cancelled or refused). Press Unlock to try again, or Start fresh.")
UNLOCK_NO_KEYCHAIN = ("The macOS keychain could not be opened, so secrets saved by an older version cannot be "
                      "read. Press Start fresh and enter them again.")
FILE_ERROR = ("Devvy could not keep its key file in your user folder, so secrets are kept in memory only "
              "until the engine stops.")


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


def secrets_mode() -> str:
    """'file' (a key file, no keychain) or 'keychain'. DEVVY_SECRETS_BACKEND=keychain or =file chooses;
    by default macOS uses the key file and every other system its keychain."""
    v = os.environ.get("DEVVY_SECRETS_BACKEND", "").strip().lower()
    if v in ("keychain", "file"):
        return v
    return "file" if sys.platform == "darwin" else "keychain"


def key_file_path() -> Path:
    return data_dir() / "keys" / KEY_FILE


class LocalKeyFile:
    """The vault key in a file of the user's own (mode 0600 in a 0700 folder). No keychain at all.

    It answers only for the vault key; any other item reads as missing, so nothing here can ever reach
    the keychain. `legacy` is the keychain backend used once, when the person presses Unlock."""
    local = True
    priority = 1

    def __init__(self, path: Optional[Path] = None, legacy: Any = "default"):
        self._path = Path(path) if path is not None else None
        self._legacy = legacy

    @property
    def path(self) -> Path:
        return self._path or key_file_path()

    def get_password(self, service: str, account: str) -> Optional[str]:
        if (service, account) != (VAULT_SERVICE, VAULT_ACCOUNT):
            return None
        try:
            return self.path.read_text(encoding="ascii").strip() or None
        except FileNotFoundError:
            return None

    def set_password(self, service: str, account: str, value: str) -> None:
        if (service, account) != (VAULT_SERVICE, VAULT_ACCOUNT):
            raise RuntimeError("The key file keeps only the vault key.")
        p = self.path
        p.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        try:
            os.chmod(p.parent, 0o700)
        except OSError:
            pass
        # Made once and never replaced: a second engine making its own key at the same moment keeps
        # the first one (os.link fails if the file is there), so no vault is ever left without its key.
        tmp = p.with_name(f".{KEY_FILE}.{os.getpid()}.{threading.get_ident()}.tmp")
        write_private(tmp, value.encode("ascii"))
        try:
            os.link(tmp, p)
        except FileExistsError:
            pass
        except OSError:              # no hard links here: an exclusive create instead
            try:
                fd = os.open(p, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
            except FileExistsError:
                pass
            else:
                with os.fdopen(fd, "w", encoding="ascii") as f:
                    f.write(value)
        finally:
            try:
                tmp.unlink()
            except OSError:
                pass

    def delete_password(self, service: str, account: str) -> None:
        return None

    def legacy_backend(self):
        """The keychain, for Unlock only (None: there is none)."""
        if isinstance(self._legacy, str):
            self._legacy = _default_backend()
        return self._legacy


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
        self.local = bool(getattr(backend, "local", False))   # a key file: no keychain, no prompt, no thread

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
            logger.warning("The %s did not give Devvy its key (%s).", "key file" if self.local else "system keychain",
                           type(e).__name__)
            with self._lock:
                self.error = FILE_ERROR if self.local else DENIED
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
            if self.local:                         # another engine may have made it first: use the file's
                value = self.kr.get_password(VAULT_SERVICE, VAULT_ACCOUNT) or ""
                if not value:
                    raise RuntimeError("the key file is empty")
        except Exception as e:
            logger.warning("The %s did not keep Devvy's key (%s).", "key file" if self.local else "system keychain",
                           type(e).__name__)
            with self._lock:
                self.error = FILE_ERROR if self.local else DENIED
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
            if self.local:                         # a file: read here, no thread, never a prompt
                with self._serial:
                    (self._create_now if create else self._load_now)()
                continue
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
    """One vault per keychain (or key file): every store of the engine shares the key (and its one prompt).

    "default": the key file on macOS, the system keychain elsewhere (secrets_mode()). "keychain": the
    system keychain whatever the platform."""
    if backend is None:
        return None
    with _vaults_lock:
        if isinstance(backend, str):
            name = secrets_mode() if backend == "default" else "keychain"
            entry = _vaults.get(name)
            if entry is None:
                kr = LocalKeyFile() if name == "file" else _default_backend()
                entry = _vaults[name] = (kr, _Vault(kr) if kr is not None else None)
            return entry[1]
        entry = _vaults.get(id(backend))
        if entry is None or entry[0] is not backend:
            entry = _vaults[id(backend)] = (backend, _Vault(backend))
        return entry[1]


def _empty() -> Dict[str, Any]:
    return {"secrets": {}, "checked": []}


class SecretStore:
    def __init__(self, backend="default", directory: Optional[Path] = None, service: str = SERVICE,
                 legacy_keys: Optional[Callable[[], Iterable[str]]] = None, index_key: Optional[str] = None):
        """`legacy_keys` names, from files on disk, the secrets an older version may have kept in the
        keychain one item each (key-file mode only). `index_key` is a secret that lists other ids as a
        JSON array (secret variables' `__index__`): on Unlock the ids it lists are read too, and lists
        from both sides are joined."""
        self._backend = backend
        self.legacy_keys = legacy_keys
        self.index_key = index_key
        self._unlock_error: Optional[str] = None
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

    def _file_mode(self) -> bool:
        """The key is in a file (macOS by default): this store never calls the keychain on its own."""
        v = self._vault()
        return v is not None and v.local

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
        """'none' (no keychain), 'unknown' (not asked yet), 'waiting', 'ready' or 'denied'.

        Key-file mode: 'not-used' (the keychain is not used), 'locked-legacy' (an older version left
        secrets in the keychain: Unlock or Start fresh), then 'waiting' or 'denied' while unlocking."""
        v = self._vault()
        if v is None:
            return "none"
        if v.local:
            if v.error:
                return "not-used"
            if not self.legacy_pending():
                return "not-used"
            if _unlocking():
                return "waiting"
            return "denied" if self._unlock_error else "locked-legacy"
        if self._denied or self._legacy_file_denied:
            return "denied"
        return v.state

    @property
    def message(self) -> str:
        state = self.keychain
        v = self._vault()
        if v is not None and v.local:
            if v.error:
                return v.error
            return {"waiting": UNLOCK_WAITING, "denied": self._unlock_error or UNLOCK_DENIED,
                    "locked-legacy": LEGACY_MESSAGE}.get(state, FILE_MESSAGE)
        if state == "waiting":
            return WAITING
        if state == "denied":
            v = self._vault()
            return (v.error if v and v.error else LEGACY_DENIED)
        return ""

    def status(self) -> Dict[str, Any]:
        out = {"kind": self.kind, "persistent": self.persistent, "keychain": self.keychain, "message": self.message}
        if self._file_mode():
            out["legacy"] = self.legacy_pending()
        return out

    def retry(self) -> Dict[str, Any]:
        """The app's "Try again": forget refusals and ask the keychain again (once). Key-file mode: never asks."""
        v = self._vault()
        if v is not None and v.local:
            return self.status()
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
        return self._base() / (_LOCAL_FILE if self._file_mode() else _FILE_NAME)

    def _legacy_path(self) -> Path:
        return self._base() / _LEGACY_FILE

    def _on_disk(self) -> bool:
        return self._path().exists() or self._legacy_path().exists()

    # -- key-file mode: secrets an older version left in the keychain ----------------------
    def _record_path(self) -> Path:
        return self._base() / _LEGACY_RECORD

    def _legacy_record(self) -> List[str]:
        """The names an older version may have kept one keychain item each, as first seen on disk.

        Written the first time this store runs in key-file mode, so names made since (new sign-ins,
        new connections) are never taken for old ones. Unlock and Start fresh empty it."""
        p = self._record_path()
        if p.exists():
            try:
                raw = json.loads(p.read_text(encoding="utf-8"))
                return [str(k) for k in raw.get("keys", [])] if isinstance(raw, dict) else []
            except Exception:
                return []
        keys: List[str] = []
        if self.legacy_keys is not None:
            try:
                keys = sorted({str(k) for k in self.legacy_keys() if k})
            except Exception:
                logger.warning("Could not list what an older version may have kept in the keychain.")
                keys = []
        self._save_record(keys)
        return keys

    def _save_record(self, keys: Iterable[str]) -> None:
        p = self._record_path()
        try:
            p.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
            write_private(p, json.dumps({"keys": sorted(set(keys))}).encode("utf-8"))
        except OSError:
            logger.warning("Could not write %s.", _LEGACY_RECORD)

    def _old_files(self) -> List[Path]:
        return [p for p in (self._base() / _FILE_NAME, self._legacy_path()) if p.exists()]

    def legacy_pending(self) -> bool:
        """Key-file mode: an older version may have left secrets in the keychain. Decided from files
        alone; the keychain is never asked."""
        v = self._vault()
        if v is None or not v.local:
            return False
        if self._old_files():
            return True
        keys = self._legacy_record()
        if not keys:
            return False
        k = v._key if v._key or v._loaded else (v.key(create=False) if not v.error else None)
        with self._lock:
            data = self._read(k) if k else _empty()
        done = set(data["secrets"]) | set(data["checked"])
        return any(name not in done for name in keys)

    def start_fresh(self) -> Dict[str, Any]:
        """Key-file mode: leave what an older version kept in the keychain. Its files are kept as *.old."""
        v = self._vault()
        if v is None or not v.local:
            return self.status()
        with self._lock:
            for p in self._old_files():
                p.replace(_free_name(p.with_name(p.name + ".old")))
            self._save_record([])
            k = v.key(create=False) if not v.error else None
            if k and self._path().exists():
                data = self._read(k)
                data["checked"] = []
                self._write(k, data)
            self._unlock_error = None
        return self.status()

    def _unlock_now(self, kr, old_key: Callable[[], Optional[str]]) -> None:
        """On the keychain thread: read what an older version kept in the keychain, once, and keep it
        under the key file. Values saved or deleted here since then win. Raises on a refusal (what was
        read before it is kept, and the rest is tried again at the next Unlock)."""
        v = self._vault()
        if v is None or not v.local:
            return
        found: Dict[str, str] = {}
        skip: Set[str] = set()
        index_lists: List[str] = []
        done_files: List[Tuple[Path, Optional[str]]] = []
        from cryptography.fernet import Fernet
        vp = self._base() / _FILE_NAME
        if vp.exists():
            key = old_key()                                   # may raise: nothing changes
            raw = None
            if key:
                try:
                    raw = json.loads(Fernet(key.encode()).decrypt(vp.read_bytes()).decode())
                except Exception:
                    raw = None
            if isinstance(raw, dict):
                if isinstance(raw.get("secrets"), dict):
                    found.update({str(k): str(val) for k, val in raw["secrets"].items()})
                if isinstance(raw.get("checked"), list):
                    skip.update(str(k) for k in raw["checked"])
                done_files.append((vp, None))
            else:
                logger.warning("The vault of an older version could not be read; its secrets must be entered again.")
                done_files.append((vp, _FILE_NAME + ".unreadable"))
        lp = self._legacy_path()
        if lp.exists():
            fk = kr.get_password(self._service, _FILE_KEY)    # may raise
            try:
                raw = json.loads(Fernet(fk.encode()).decrypt(lp.read_bytes()).decode()) if fk else None
            except Exception:
                raw = None
            if isinstance(raw, dict):
                for k, val in raw.items():
                    found.setdefault(str(k), str(val))
                done_files.append((lp, None))
            else:
                logger.warning("An older encrypted secrets file could not be read; its secrets must be entered again.")
                done_files.append((lp, _LEGACY_FILE + ".unreadable"))
        refused: List[str] = []
        tried: Set[str] = set()

        def read_items(names: Iterable[str]) -> None:
            for name in names:
                if name in found or name in skip or name in tried:
                    continue
                tried.add(name)
                try:
                    val = _read_old_item(kr, self._service, name)
                except Exception:
                    refused.append(name)
                    continue
                if val is not None:
                    found[name] = val

        read_items(self._legacy_record())
        if self.index_key and self.index_key in found:
            read_items(_ids_in(found[self.index_key]))
        # Keep it under the key file. Newer values (saved or deleted since the update) win.
        key = v.key(create=True)
        if not key:
            raise RuntimeError("no key file")
        with self._lock:
            data = self._read(key)
            for name, val in found.items():
                if name == self.index_key and name in data["secrets"]:
                    data["secrets"][name] = json.dumps(sorted(set(_ids_in(data["secrets"][name])) | set(_ids_in(val))))
                elif name not in data["secrets"] and name not in data["checked"]:
                    data["secrets"][name] = val
            if not refused:
                data["checked"] = []
            self._write(key, data)
            for p, unreadable in done_files:
                if unreadable:
                    p.replace(_free_name(p.with_name(unreadable)))
                else:
                    try:
                        p.unlink()
                    except OSError:
                        pass
            self._save_record(refused)
        if refused:
            raise KeychainDenied(UNLOCK_DENIED)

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
            p.replace(p.with_name(p.name + ".unreadable"))   # keep it rather than overwrite it
            self._unreadable = False
        # Key-file mode keeps what was deleted while old secrets wait to be unlocked, so they do not come back.
        if not data["secrets"] and not (self._file_mode() and data["checked"]):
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
        """The vault key, with the old secrets.enc moved in. Raises KeychainWaiting / KeychainDenied.

        Key-file mode: the key file only; old files wait for Unlock."""
        if v.local:
            self._legacy_record()                  # names seen on disk before anything new is saved
            return v.key(create=create)
        if (self._base() / _LOCAL_FILE).exists():  # back from key-file mode: those secrets come along
            key = v.key(create=True)
            if key:
                self._import_local(key)
        key = v.key(create=create)
        if not self._legacy_file_done and self._legacy_path().exists():
            v.run(f"legacy-file:{self._service}:{self._base()}", lambda: self._migrate_file_now(v))
            key = v.key(create=False)
        self._legacy_file_done = True
        return key

    def _import_local(self, key: str) -> None:
        """Keychain mode (opt-in): take in what key-file mode kept here, then remove its file."""
        p = self._base() / _LOCAL_FILE
        fk = LocalKeyFile().get_password(VAULT_SERVICE, VAULT_ACCOUNT)
        if not fk or not p.exists():
            return
        try:
            from cryptography.fernet import Fernet
            raw = json.loads(Fernet(fk.encode()).decrypt(p.read_bytes()).decode())
            found = {str(k): str(val) for k, val in (raw.get("secrets") or {}).items()}
        except Exception:
            logger.warning("Secrets kept with the key file could not be read.")
            return
        with self._lock:
            data = self._read(key)
            for k, val in found.items():
                data["secrets"][k] = val          # newer than anything in the keychain vault
            data["checked"] = sorted(set(data["checked"]) | set(found))
            self._write(key, data)
        try:
            p.unlink()
        except OSError:
            pass

    def migrate(self, keys: Iterable[str]) -> None:
        """Move these secrets from the old layout in one pass (each old item is read once).

        Key-file mode: nothing (old items are read only on Unlock)."""
        v = self._vault()
        if v is None or v.local:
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
        if v.local:
            return None                          # never the keychain: old secrets wait for Unlock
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
        if v.local and self.legacy_pending():
            k = k or v.key(create=True)          # remember the deletion, so Unlock does not bring it back
            if not k:
                return
            with self._lock:
                data = self._read(k)
                data["secrets"].pop(key, None)
                data["checked"] = sorted(set(data["checked"]) | {key})
                self._write(k, data)
            return
        if not k:
            return
        with self._lock:
            data = self._read(k)
            if key in data["secrets"]:
                del data["secrets"][key]
                self._write(k, data)



# -- key-file mode: Unlock and Start fresh ------------------------------------------------------
UNLOCK_OP = "unlock-legacy"
_unlock_lock = threading.Lock()
_unlock_vault: Optional[_Vault] = None


def _unlocking() -> bool:
    v = _unlock_vault
    return v is not None and v.pending(UNLOCK_OP)


def _free_name(p: Path) -> Path:
    if not p.exists():
        return p
    n = 2
    while p.with_name(f"{p.name}.{n}").exists():
        n += 1
    return p.with_name(f"{p.name}.{n}")


def _ids_in(raw: str) -> List[str]:
    try:
        ids = json.loads(raw)
    except (TypeError, ValueError):
        return []
    return [str(i) for i in ids if isinstance(i, str)] if isinstance(ids, list) else []


def _read_old_item(kr, service: str, name: str) -> Optional[str]:
    """One secret of the oldest layout (one item, or a head item naming its parts). Raises on a refusal."""
    head = kr.get_password(service, name)
    if head is None:
        return None
    if head.startswith("parts:"):
        try:
            n = int(head[6:] or 0)
        except ValueError:
            n = 0
        parts = [kr.get_password(service, f"{name}#{i}") for i in range(n)]
        return "".join(parts) if all(p is not None for p in parts) else None  # type: ignore[arg-type]
    return head[4:] if head.startswith("val:") else head


def _read_old_vault_key(kr) -> Optional[str]:
    """The key of an older version's vault.enc: from the security tool's item first (no prompt when an
    earlier version already moved it there), then the engine's own item (macOS asks once)."""
    if isinstance(kr, MacSecurityKeychain):
        value = kr._cli_get()
        if value:
            return value
        return kr.inner.get_password(VAULT_SERVICE, VAULT_ACCOUNT)
    return kr.get_password(VAULT_SERVICE, VAULT_ACCOUNT)


def unlock_legacy(stores: Iterable["SecretStore"]) -> None:
    """The person pressed Unlock: read every store's old secrets from the keychain, once, and keep them
    under the key file. The only place key-file mode ever calls the keychain.

    One question at a time, shared by every caller (a second press joins the first). Waits up to
    TIMEOUT for the person to answer macOS, then raises KeychainWaiting while the prompt stays up; the
    work goes on and its result is kept when they answer."""
    global _unlock_vault
    todo = [s for s in stores if s._file_mode() and s.legacy_pending()]
    if not todo:
        return
    kr = todo[0]._vault().kr.legacy_backend()   # type: ignore[union-attr]
    if kr is None:
        for s in todo:
            s._unlock_error = UNLOCK_NO_KEYCHAIN
        return
    with _unlock_lock:
        if _unlock_vault is None or _unlock_vault.kr is not kr:
            _unlock_vault = _Vault(kr)
        lv = _unlock_vault

    def work() -> None:
        cache: Dict[str, Optional[str]] = {}

        def old_key() -> Optional[str]:
            if "key" not in cache:
                cache["key"] = _read_old_vault_key(kr)
            return cache["key"]
        for s in todo:
            try:
                s._unlock_now(kr, old_key)
                s._unlock_error = None
            except Exception as e:   # noqa: BLE001 - said to the person; the rest goes on
                logger.warning("Secrets of an older version could not all be read from the keychain (%s).", type(e).__name__)
                s._unlock_error = UNLOCK_DENIED
    for s in todo:
        s._unlock_error = None
    lv.run(UNLOCK_OP, work)


def start_fresh(stores: Iterable["SecretStore"]) -> None:
    """The person chose Start fresh: old files are kept as *.old and never read; the keychain is not asked."""
    for s in stores:
        if s._file_mode():
            s.start_fresh()
