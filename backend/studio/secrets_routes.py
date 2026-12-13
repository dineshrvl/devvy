"""Secret variable values: kept in the operating system keychain, not in the app's saved data.

Environment variables marked secret (studio/src/core/variables.ts) keep only their name and a
marker in the app's saved data (localStorage and devvy_app_store, store_routes.py). Their values
live here, in the same secure store that cloud sign-ins use (connectors/secrets_store.py), under a
service of their own ("Devvy Studio Variables"):

1. the OS keychain (macOS Keychain, Windows Credential Manager, the Secret Service / KWallet on
   Linux), one entry per value, split into parts where the keychain limits an entry's size
   (Windows Credential Manager allows about 1280 characters),
2. else a file encrypted with a key kept in the keychain (<data dir>/variables/secrets.enc),
3. else memory only, for this run of the engine. The app is told (`kind: "memory"`) and then keeps
   its own copy as before instead of losing the values, and says so.

Each value is stored under a stable id the app gives it (a random id kept with the variable). The
keychain cannot list its entries, so the ids in use are kept in a small file next to the encrypted
file (<data dir>/variables/index.json, ids only, never values, readable only by the user). Reading
that list does not touch the keychain, so a person with no secret values never sees the system ask
for their password (macOS asks before an app it does not recognise reads a keychain item; Linux asks
to unlock a locked keyring). The keychain is opened only to read or write actual values. Older
versions kept the list in a keychain entry (`__index__`); it is read once, if the file is missing,
and still updated when values change so an older version finds them.

    GET    /api/studio/secrets         {kind, persistent, values: {id: value}}
    POST   /api/studio/secrets         {put: {id: value}, delete: [id]} -> {kind, stored: {id: where}}
    DELETE /api/studio/secrets/{id}    -> {ok}
    POST   /api/studio/secrets/export  {include_values: true} -> {kind, persistent, count, values}
                                       (Export My Data… with secret values; refused without the flag)

The desktop app and the VS Code extension on this computer share them, like the rest of the saved
data. Values are never logged. The engine key is required, as for every engine route
(engine_guard.py). Never served by the public server (public_guard.py NEVER_PUBLIC lists "secrets"
and these routes refuse in public mode all the same), nor by a remote runner, which is not the
user's computer and has no keychain of theirs.
"""
from __future__ import annotations

import json
import os
import re
import threading
from pathlib import Path
from typing import Dict, List, Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from .exec_routes import refuse_public

router = APIRouter(prefix="/secrets", tags=["studio-secrets"])

SERVICE = "Devvy Studio Variables"
INDEX = "__index__"
INDEX_FILE = "index.json"
ID = re.compile(r"^[A-Za-z0-9_.:-]{1,200}$")
MAX_VALUE = 1024 * 1024        # characters in one value
MAX_BATCH = 2000

_lock = threading.RLock()
_store = None


def _refuse() -> None:
    refuse_public()
    if os.environ.get("DEVVY_ENGINE_REMOTE") == "1":
        raise HTTPException(404, "Not found")


def secret_store():
    """The secure store for variable values (created on first use)."""
    global _store
    with _lock:
        if _store is None:
            from connectors.paths import data_dir
            from connectors.secrets_store import SecretStore
            d = data_dir() / "variables"
            fresh = not d.exists()
            d.mkdir(parents=True, exist_ok=True)
            try:
                os.chmod(d, 0o700)
            except OSError:
                pass
            _store = SecretStore(directory=d, service=SERVICE)
            if fresh and _store.persistent:
                # A new install has no values anywhere: start the list empty, without asking the keychain.
                _write_index_file(_store, [])
        return _store


def set_store_for_tests(store) -> None:
    global _store
    _store = store


def _index_file(store) -> Optional[Path]:
    """The file listing the ids in use, for a store that keeps values on this computer."""
    d = getattr(store, "directory", None)
    return Path(d) / INDEX_FILE if d and store.persistent else None


def _clean(ids) -> List[str]:
    return [i for i in ids if isinstance(i, str) and ID.match(i) and i != INDEX] if isinstance(ids, list) else []


def _write_index_file(store, ids: List[str]) -> None:
    f = _index_file(store)
    if f is None:
        return
    from connectors.paths import write_private
    f.parent.mkdir(parents=True, exist_ok=True)
    write_private(f, json.dumps(sorted(set(ids))).encode())


def _index(store) -> List[str]:
    f = _index_file(store)
    if f is not None and f.exists():
        try:
            return _clean(json.loads(f.read_text()))
        except (OSError, ValueError):
            pass  # unreadable: fall back to the keychain's copy below
    raw = store.get(INDEX)
    try:
        ids = _clean(json.loads(raw)) if raw else []
    except ValueError:
        ids = []
    if f is not None:
        try:
            _write_index_file(store, ids)
        except OSError:
            pass
    return ids


def _save_index(store, ids: List[str], before: Optional[List[str]] = None) -> None:
    ids = sorted(set(ids))
    try:
        _write_index_file(store, ids)
    except OSError:
        pass
    # Keep the keychain's copy for older versions, only when the list changes (opening the keychain
    # here is expected: a value is being written or removed).
    if before is not None and sorted(set(before)) == ids:
        return
    if ids:
        store.set(INDEX, json.dumps(ids))
    else:
        store.delete(INDEX)


def _check_id(i: str) -> str:
    if not ID.match(i) or i == INDEX:
        raise HTTPException(422, "Not a secret id.")
    return i


def _values(store) -> Dict[str, str]:
    """Every stored value by id."""
    with _lock:
        values: Dict[str, str] = {}
        for i in _index(store):
            v = store.get(i)
            if v is not None:
                values[i] = v
        return values


class Batch(BaseModel):
    put: Dict[str, str] = Field(default_factory=dict)
    delete: List[str] = Field(default_factory=list, max_length=MAX_BATCH)


@router.get("")
async def read_all():
    _refuse()
    store = secret_store()
    values = _values(store)
    return {"kind": store.kind, "persistent": store.persistent, "values": values}


@router.post("")
async def write(b: Batch):
    _refuse()
    if len(b.put) > MAX_BATCH:
        raise HTTPException(413, "Too many values at once.")
    for i, v in b.put.items():
        _check_id(i)
        if len(v) > MAX_VALUE:
            raise HTTPException(413, "A secret value is too large.")
    for i in b.delete:
        _check_id(i)
    store = secret_store()
    stored: Dict[str, str] = {}
    with _lock:
        before = _index(store)
        ids = set(before)
        for i in b.delete:
            store.delete(i)
            ids.discard(i)
        for i, v in b.put.items():
            stored[i] = store.set(i, v)
            ids.add(i)
        _save_index(store, list(ids), before)
        return {"kind": store.kind, "persistent": store.persistent, "stored": stored}


class ExportRequest(BaseModel):
    # The person chose to export secret values (Export My Data… "With secret values"). Required, so
    # nothing reads the values out for an export by mistake.
    include_values: bool = False


@router.post("/export")
async def export_values(b: ExportRequest):
    """Every value, for an export file the person asked to include secret values in (#37).

    The same values as GET, behind an explicit opt-in. Nothing about the values is logged."""
    _refuse()
    if not b.include_values:
        raise HTTPException(400, "Exporting secret values needs include_values: true.")
    store = secret_store()
    values = _values(store)
    return {"kind": store.kind, "persistent": store.persistent, "count": len(values), "values": values}


@router.delete("/{secret_id}")
async def remove(secret_id: str):
    _refuse()
    _check_id(secret_id)
    store = secret_store()
    with _lock:
        before = _index(store)
        store.delete(secret_id)
        _save_index(store, [i for i in before if i != secret_id], before)
    return {"ok": True}

