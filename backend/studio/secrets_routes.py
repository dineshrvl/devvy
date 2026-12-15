"""Secret variable values: kept in the engine's secure store, not in the app's saved data.

Environment variables marked secret (studio/src/core/variables.ts) keep only their name and a
marker in the app's saved data (localStorage and devvy_app_store, store_routes.py). Their values
live here, in the same secure store that cloud sign-ins use (connectors/secrets_store.py), under a
service of their own ("Devvy Studio Variables"):

1. a file encrypted with a key shared with every other store of the engine
   (<data dir>/variables/...): on macOS the key is in a file in the user's folder and the keychain is
   never asked; on Windows and Linux it is ONE system keychain item (Credential Manager, the Secret
   Service / KWallet), which does not ask,
2. else memory only, for this run of the engine. The app is told (`kind: "memory"`) and then keeps
   its own copy as before instead of losing the values, and says so.

On macOS, values an older version kept in the keychain stay there until the person presses Unlock
(read once, then kept under the key file) or Start fresh (`legacy: true`, `keychain: "locked-legacy"`
until then). Elsewhere they are moved into the file on first use.

Each value is stored under a stable id the app gives it (a random id kept with the variable). The
ids in use are kept in one more entry (`__index__`).

    GET    /api/studio/secrets         {kind, persistent, keychain, message, values: {id: value}}
    POST   /api/studio/secrets         {put: {id: value}, delete: [id]} -> {kind, stored: {id: where}}
    DELETE /api/studio/secrets/{id}    -> {ok}
    POST   /api/studio/secrets/export  {include_values: true} -> {kind, persistent, count, values}
                                       (Export My Data… with secret values; refused without the flag)
    GET    /api/studio/secrets/keychain        {kind, persistent, keychain, message, legacy?} (never asks the keychain)
    POST   /api/studio/secrets/keychain/retry  "Try again" after a refused or unanswered keychain prompt
    POST   /api/studio/secrets/legacy/unlock   macOS: read what older versions kept in the keychain, once,
                                               for every store (variables, databases, cloud connections)
    POST   /api/studio/secrets/legacy/fresh    macOS: leave it; the old files are kept as *.old

While macOS waits for the person to answer its keychain prompt, or after they refused it, the
routes answer 503 with a plain message (and the header X-Devvy-Keychain: waiting | denied).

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
from typing import Dict, List

from fastapi import APIRouter, HTTPException
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, Field

from .exec_routes import refuse_public

router = APIRouter(prefix="/secrets", tags=["studio-secrets"])

SERVICE = "Devvy Studio Variables"
INDEX = "__index__"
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
            d.mkdir(parents=True, exist_ok=True)
            try:
                os.chmod(d, 0o700)
            except OSError:
                pass
            _store = SecretStore(directory=d, service=SERVICE, legacy_keys=_legacy_keys, index_key=INDEX)
        return _store


def set_store_for_tests(store) -> None:
    global _store
    _store = store


def _legacy_keys() -> List[str]:
    """The ids an older version may have kept in the keychain: secret variables the app saved with
    `stored: "keychain"` (read from the app's saved data on disk), and the index that lists them."""
    from .store_routes import saved_values
    sids = set()

    def walk(v, depth=0):
        if depth > 12:
            return
        if isinstance(v, dict):
            if v.get("stored") == "keychain" and isinstance(v.get("sid"), str) and ID.match(v["sid"]):
                sids.add(v["sid"])
            for x in v.values():
                walk(x, depth + 1)
        elif isinstance(v, list):
            for x in v:
                walk(x, depth + 1)
    for value in saved_values("value LIKE ?", ("%keychain%",)):
        walk(value)
    return [INDEX, *sorted(sids)] if sids else []


_engine_stores = None


def engine_stores() -> List:
    """Every secure store of the engine (they share one key): variables, databases, cloud connections."""
    if _engine_stores is not None:
        return list(_engine_stores())
    out = [secret_store()]
    try:
        from . import db_routes
        out.append(db_routes.secret_store())
    except Exception:  # noqa: BLE001 - a store that cannot load is simply not there
        pass
    try:
        from connectors.routes import get_services
        out.append(get_services().secrets)
    except Exception:  # noqa: BLE001
        pass
    seen, unique = set(), []
    for s in out:
        if id(s) not in seen:
            seen.add(id(s))
            unique.append(s)
    return unique


def set_engine_stores_for_tests(fn) -> None:
    global _engine_stores
    _engine_stores = fn


def legacy_unlock(stores: List) -> None:
    """Unlock for every store; a prompt still on screen after the wait is said in the status, not an error."""
    from connectors.secrets_store import KeychainWaiting, unlock_legacy
    try:
        unlock_legacy(stores)
    except KeychainWaiting:
        pass


def legacy_fresh(stores: List) -> None:
    from connectors.secrets_store import start_fresh
    start_fresh(stores)


def _index(store) -> List[str]:
    raw = store.get(INDEX)
    try:
        ids = json.loads(raw) if raw else []
        return [i for i in ids if isinstance(i, str) and ID.match(i)]
    except ValueError:
        return []


def _save_index(store, ids: List[str]) -> None:
    if ids:
        store.set(INDEX, json.dumps(sorted(set(ids))))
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
        ids = _index(store)
        store.migrate(ids)          # values kept by an older version: moved in one pass
        for i in ids:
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
    values = await run_in_threadpool(_values, store)
    return {**store.status(), "values": values}


@router.get("/keychain")
async def keychain_status():
    """Where values are kept and whether the keychain answered. Never asks the keychain itself."""
    _refuse()
    return secret_store().status()


@router.post("/keychain/retry")
async def keychain_retry():
    """"Try again" after a refused or unanswered keychain prompt: asks once more (one prompt)."""
    _refuse()
    store = secret_store()
    return await run_in_threadpool(store.retry)


@router.post("/legacy/unlock")
async def unlock_old_secrets():
    """macOS: the person pressed Unlock. The only route that makes key-file mode read the keychain."""
    _refuse()
    stores = engine_stores()
    await run_in_threadpool(legacy_unlock, stores)
    return {**secret_store().status(), "stores": [s.status() for s in stores]}


@router.post("/legacy/fresh")
async def start_fresh():
    """macOS: the person chose Start fresh. The keychain is not asked."""
    _refuse()
    stores = engine_stores()
    await run_in_threadpool(legacy_fresh, stores)
    return {**secret_store().status(), "stores": [s.status() for s in stores]}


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

    def work() -> Dict[str, str]:
        stored: Dict[str, str] = {}
        with _lock:
            ids = set(_index(store))
            for i in b.delete:
                store.delete(i)
                ids.discard(i)
            for i, v in b.put.items():
                stored[i] = store.set(i, v)
                ids.add(i)
            _save_index(store, list(ids))
        return stored
    stored = await run_in_threadpool(work)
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
    values = await run_in_threadpool(_values, store)
    return {"kind": store.kind, "persistent": store.persistent, "count": len(values), "values": values}


@router.delete("/{secret_id}")
async def remove(secret_id: str):
    _refuse()
    _check_id(secret_id)
    store = secret_store()

    def work() -> None:
        with _lock:
            store.delete(secret_id)
            _save_index(store, [i for i in _index(store) if i != secret_id])
    await run_in_threadpool(work)
    return {"ok": True}

