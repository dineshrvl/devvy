"""Database Studio (/api/studio/db/*): query ClickHouse, PostgreSQL, MySQL/MariaDB, SQLite, DuckDB,
MongoDB and Redis from the app. The providers live in studio/dbstudio/ (base.py has the interface).

    GET    /db/providers                  which providers this engine can run
    GET    /db/secrets/{id}               which secrets a connection has saved (never their values)
    PUT    /db/secrets/{id}               {put: {password: ...}, delete: [...]}: save in the secure store
    DELETE /db/secrets/{id}               forget a connection's secrets
    POST   /db/secrets/{id}/copy          {to}: a duplicated connection keeps the password
    POST   /db/test                       {connection, secrets?} -> {version, ms}: connect once and close
    POST   /db/tree                       {sessionId, connection, path} -> {nodes}: one level of the schema tree
    POST   /db/query                      {sessionId, queryId, connection, sql, limit, timeout, confirmed, explain}
                                          -> {results: [...], error?} or {needsConfirm: [...]}
    POST   /db/cancel                     {queryId}: stop a running query
    POST   /db/close                      {sessionId} or {connectionId}: close open connections
    GET    /db/sessions                   the open connections (for the app's status line)

Connections (host, port, user, options) are saved by the app with its other data; passwords, SSH
passwords, private keys and passphrases are saved here, in the engine's secure store (the same
encrypted vault as secret variables, connectors/secrets_store.py, under a service of its own: on
macOS its key is a file in the user's folder, elsewhere one keychain item), and are never
sent back to the app. A request may carry `secrets` for a connection not saved yet (Test connection).

Safety, on the engine side as well as in the app:
- read-only connections: every statement must be a read (dbstudio/sqltext.py, or the provider's own
  rule for MongoDB and Redis), checked before anything runs, and the session itself is read-only
  where the server allows it (PostgreSQL, MySQL, SQLite, DuckDB files, ClickHouse);
- DROP, TRUNCATE, DELETE or UPDATE without WHERE (and FLUSHDB, deleteMany({}), drop()) run only
  with `confirmed: true`; without it the answer lists them for the app to ask;
- results are read as a stream and capped (row limit, at most 100,000 rows and about 32 MB);
- every query has a time limit (the server's own where it has one, and a watchdog that cancels);
- connections close when the app closes the tab or the connection, after the idle timeout, and when
  the engine stops; at most 8 are open to one database and 64 in all (dbstudio/sessions.py);
- a connection that drops (server restarted, network change, idle connection cut) is reopened on the
  next request; a statement that only reads is run again at once, one that writes is not (the answer
  says it may or may not have been applied).

Nothing here is imported at engine start beyond this module, base.py and sqltext.py: sessions,
providers and drivers load with the first request, each driver only when a connection of its kind
opens. DuckDB is an add-on the engine downloads on first use (addons.py, addons_routes.py).

Engine only: the key is required (engine_guard.py), never on the public server (public_guard.py lists
"db" in NEVER_PUBLIC and these routes refuse in public mode all the same), not for websites paired
with the engine (they would reach the user's databases), and not on a remote runner.
"""
from __future__ import annotations

import json
import os
import re
import threading
import time
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field
from starlette.concurrency import run_in_threadpool

from .dbstudio import PROVIDERS, available
from .dbstudio.base import DbError, RunOpts, clamp_limit, clamp_timeout
from .exec_routes import refuse_public

TREE_TIMEOUT = 60.0


class _LazySessions:
    """dbstudio/sessions.py, loaded with the first request: nothing database-related loads at engine start."""

    def __getattr__(self, name):
        from .dbstudio.sessions import SESSIONS as real
        return getattr(real, name)


SESSIONS = _LazySessions()

router = APIRouter(prefix="/db", tags=["studio-db"])

SERVICE = "Devvy Database Studio"
SECRET_FIELDS = ("password", "sshPassword", "sshPrivateKey", "sshPassphrase")
ID = re.compile(r"^[A-Za-z0-9_.:-]{1,120}$")
MAX_SQL = 5 * 1024 * 1024
MAX_SECRET = 64 * 1024

_lock = threading.RLock()
_store = None


# ------------------------------------------------------------------------------------ who may call

def guard(request: Request) -> None:
    refuse_public()
    if os.environ.get("DEVVY_ENGINE_REMOTE") == "1":
        raise HTTPException(404, "Not found")
    if request.scope.get("devvy_auth") == "pair":
        raise HTTPException(403, "Database Studio works in the Devvy desktop app and the VS Code extension, not from a website.")


# ------------------------------------------------------------------------------------ secure store

def secret_store():
    global _store
    with _lock:
        if _store is None:
            from connectors.paths import data_dir
            from connectors.secrets_store import SecretStore
            d = data_dir() / "databases"
            d.mkdir(parents=True, exist_ok=True)
            try:
                os.chmod(d, 0o700)
            except OSError:
                pass
            _store = SecretStore(directory=d, service=SERVICE, legacy_keys=_legacy_keys)
        return _store


CONNECTIONS_KEY = "devvy:database-studio:connections"


def _legacy_keys() -> List[str]:
    """Saved connections that may have a password an older version kept in the keychain (read from the
    app's saved data on disk). A local file without SSH has none."""
    from .store_routes import saved_values
    out = set()
    for conns in saved_values("ns = 'ls' AND key = ?", (CONNECTIONS_KEY,)):
        for c in conns if isinstance(conns, list) else []:
            if not isinstance(c, dict) or not isinstance(c.get("id"), str) or not ID.match(c["id"]):
                continue
            ssh = c.get("ssh") if isinstance(c.get("ssh"), dict) else {}
            if c.get("kind") in ("sqlite", "duckdb") and not ssh.get("enabled"):
                continue
            out.add(f"conn:{c['id']}")
    return sorted(out)


def set_store_for_tests(store) -> None:
    global _store
    _store = store


def _check_id(i: str) -> str:
    if not ID.match(i or ""):
        raise HTTPException(422, "Not a connection id.")
    return i


def load_secrets(conn_id: str) -> Dict[str, str]:
    if not conn_id or not ID.match(conn_id):
        return {}
    raw = secret_store().get(f"conn:{conn_id}")
    try:
        d = json.loads(raw) if raw else {}
    except ValueError:
        return {}
    return {k: v for k, v in d.items() if k in SECRET_FIELDS and isinstance(v, str)}


def _save_secrets(conn_id: str, values: Dict[str, str]) -> str:
    store = secret_store()
    if values:
        return store.set(f"conn:{conn_id}", json.dumps(values))
    store.delete(f"conn:{conn_id}")
    return "none"


def _has(values: Dict[str, str]) -> Dict[str, bool]:
    return {k: bool(values.get(k)) for k in SECRET_FIELDS}


# ------------------------------------------------------------------------------------ models

class Connection(BaseModel):
    """A saved connection as the app keeps it. Secret fields are refused here: they go to the secure store."""
    model_config = ConfigDict(extra="allow")
    id: str = ""
    kind: str

    def as_dict(self) -> Dict[str, Any]:
        d = self.model_dump()
        for k in SECRET_FIELDS:
            if d.get(k):
                raise HTTPException(422, "Passwords and keys are not sent with the connection; they are kept in the engine's secure store.")
            d.pop(k, None)
        if self.kind not in PROVIDERS:
            raise HTTPException(422, f"Unknown kind of database: {self.kind}.")
        return d


class SecretsBody(BaseModel):
    put: Dict[str, str] = Field(default_factory=dict)
    delete: List[str] = Field(default_factory=list)


class CopyBody(BaseModel):
    to: str


class TestBody(BaseModel):
    connection: Connection
    secrets: Dict[str, str] = Field(default_factory=dict)


class TreeBody(BaseModel):
    sessionId: str
    connection: Connection
    path: List[str] = Field(default_factory=list, max_length=8)


class QueryBody(BaseModel):
    sessionId: str
    queryId: str = ""
    connection: Connection
    sql: str
    limit: Optional[int] = None
    timeout: Optional[float] = None
    confirmed: bool = False
    explain: bool = False


class CancelBody(BaseModel):
    queryId: str


class CloseBody(BaseModel):
    sessionId: Optional[str] = None
    connectionId: Optional[str] = None


def _fail(e: DbError) -> HTTPException:
    return HTTPException(e.status if 400 <= e.status < 600 else 400, str(e))


def _secrets_for(cfg: Dict[str, Any], extra: Optional[Dict[str, str]] = None) -> Dict[str, str]:
    s = load_secrets(str(cfg.get("id") or ""))
    for k, v in (extra or {}).items():
        if k in SECRET_FIELDS and isinstance(v, str) and v:
            s[k] = v
    return s


# ------------------------------------------------------------------------------------ routes

@router.get("/providers")
async def providers(request: Request):
    guard(request)
    return {"available": await run_in_threadpool(available)}


@router.get("/secrets/{conn_id}")
async def secrets_get(conn_id: str, request: Request):
    guard(request)
    _check_id(conn_id)
    store = secret_store()
    return {"has": _has(await run_in_threadpool(load_secrets, conn_id)), **store.status()}


@router.put("/secrets/{conn_id}")
async def secrets_put(conn_id: str, b: SecretsBody, request: Request):
    guard(request)
    _check_id(conn_id)
    for k, v in b.put.items():
        if k not in SECRET_FIELDS:
            raise HTTPException(422, f"{k} is not a connection secret.")
        if len(v) > MAX_SECRET:
            raise HTTPException(413, "A secret value is too large.")

    def work():
        with _lock:
            cur = load_secrets(conn_id)
            for k in b.delete:
                cur.pop(k, None)
            for k, v in b.put.items():
                if v:
                    cur[k] = v
                else:
                    cur.pop(k, None)
            where = _save_secrets(conn_id, cur)
        SESSIONS.close_connection(conn_id)  # the next query connects with the new password
        return cur, where
    cur, where = await run_in_threadpool(work)
    store = secret_store()
    return {"has": _has(cur), "stored": where, **store.status()}


@router.delete("/secrets/{conn_id}")
async def secrets_delete(conn_id: str, request: Request):
    guard(request)
    _check_id(conn_id)

    def work():
        with _lock:
            secret_store().delete(f"conn:{conn_id}")
        SESSIONS.close_connection(conn_id)
    await run_in_threadpool(work)
    return {"ok": True}


@router.post("/secrets/{conn_id}/copy")
async def secrets_copy(conn_id: str, b: CopyBody, request: Request):
    guard(request)
    _check_id(conn_id)
    _check_id(b.to)

    def work():
        with _lock:
            vals = load_secrets(conn_id)
            if vals:
                _save_secrets(b.to, vals)
            return vals
    return {"has": _has(await run_in_threadpool(work))}


@router.post("/test")
async def test(b: TestBody, request: Request):
    guard(request)
    cfg = b.connection.as_dict()

    def work():
        t0 = time.monotonic()
        p, tunnel = SESSIONS.open_provider(cfg, _secrets_for(cfg, b.secrets))
        try:
            return {"ok": True, "version": p.version(), "ms": round((time.monotonic() - t0) * 1000, 1),
                    "tunnel": tunnel is not None}
        finally:
            p.close()
            if tunnel:
                tunnel.close()
    try:
        return await run_in_threadpool(work)
    except DbError as e:
        raise _fail(e)


def _watched(p, seconds: float, fn):
    """Run fn() with a watchdog that cancels the provider's work after `seconds`."""
    timer = threading.Timer(seconds, p.cancel)
    timer.daemon = True
    timer.start()
    try:
        return fn()
    finally:
        timer.cancel()


def tree_level(b: TreeBody, cfg: Dict[str, Any]) -> Dict[str, Any]:
    for attempt in (0, 1):
        s = SESSIONS.get(b.sessionId, cfg, _secrets_for(cfg))
        if not s.lock.acquire(timeout=30):
            raise DbError("The connection is busy. Try again in a moment.", 409)
        try:
            s.touch()
            return {"nodes": _watched(s.provider, TREE_TIMEOUT, lambda: s.provider.children(list(b.path)))[:2000]}
        except DbError as e:
            if not e.lost or attempt:
                raise
            SESSIONS.drop(s)
        finally:
            s.lock.release()
    raise AssertionError("unreachable")


@router.post("/tree")
async def tree(b: TreeBody, request: Request):
    guard(request)
    cfg = b.connection.as_dict()
    try:
        return await run_in_threadpool(tree_level, b, cfg)
    except DbError as e:
        raise _fail(e)


def run_query(b: QueryBody, cfg: Dict[str, Any]) -> Dict[str, Any]:
    if len(b.sql) > MAX_SQL:
        raise DbError("The query is larger than 5 MB.", 413)
    secrets = _secrets_for(cfg)
    s = SESSIONS.get(b.sessionId, cfg, secrets)
    p = s.provider
    stmts = p.statements(b.sql)
    if not stmts:
        raise DbError("There is nothing to run. Type a query, or select the part to run.")
    if b.explain:
        stmts = [p.explain(st) for st in stmts]
    if cfg.get("readOnly"):
        bad = [st for st in stmts if not p.is_read(st)]
        if bad:
            raise DbError(f"This connection is read-only, so only queries that read are run. Refused: {bad[0][:200]}"
                          + (f" (and {len(bad) - 1} more)" if len(bad) > 1 else "")
                          + ". Turn off Read-only in the connection's settings to change data.", 403)
    if not b.confirmed:
        ask = [{"statement": st[:500], "reason": r} for st in stmts if (r := p.needs_confirm(st))]
        if ask:
            return {"needsConfirm": ask}
    opts = RunOpts(limit=clamp_limit(b.limit), timeout=clamp_timeout(b.timeout), read_only=bool(cfg.get("readOnly")))
    if not s.lock.acquire(blocking=False):
        raise DbError("A query is already running in this tab. Wait for it, or cancel it.", 409)
    results: List[Dict[str, Any]] = []
    notes: List[str] = []
    t0 = time.monotonic()

    def done(**extra: Any) -> Dict[str, Any]:
        return {"results": results, "ms": round((time.monotonic() - t0) * 1000, 1), **extra}

    def watchdog(prov) -> None:
        opts.timed_out.set()
        prov.cancel()
    try:
        s.running, s.query_id = opts, b.queryId or None
        for i, st in enumerate(stmts):
            if opts.cancelled.is_set():
                break
            while True:
                timer = threading.Timer(opts.timeout + 2, watchdog, args=(s.provider,))
                timer.daemon = True
                timer.start()
                try:
                    results.append(s.provider.run(st, opts))
                    break
                except DbError as e:
                    if not e.lost:
                        return done(error={"message": str(e), "statement": st[:2000], "index": i, "status": e.status})
                    # The connection dropped: open a new one, and run the statement again only when it reads.
                    retry = s.provider.is_read(st) and not notes
                    old = s
                    old.running, old.query_id = None, None
                    old.lock.release()
                    SESSIONS.drop(old)
                    s = SESSIONS.get(b.sessionId, cfg, secrets)  # a plain error if the server is really gone
                    s.lock.acquire()
                    s.running, s.query_id = opts, b.queryId or None
                    if not retry:
                        return done(error={"message": f"{e} Devvy reconnected, but this statement was not run again: "
                                           "it may change data, so check whether it was applied first.",
                                           "statement": st[:2000], "index": i, "status": e.status, "reconnected": True})
                    notes.append(f"The connection was lost ({e}) and reopened; the query was run again.")
                finally:
                    timer.cancel()
            s.touch()
        return done(**({"notice": " ".join(notes)} if notes else {}))
    finally:
        s.running, s.query_id = None, None
        s.touch()
        if s.lock.locked():
            s.lock.release()


@router.post("/query")
async def query(b: QueryBody, request: Request):
    guard(request)
    cfg = b.connection.as_dict()
    try:
        return await run_in_threadpool(run_query, b, cfg)
    except DbError as e:
        raise _fail(e)


@router.post("/cancel")
async def cancel(b: CancelBody, request: Request):
    guard(request)
    s = SESSIONS.by_query(b.queryId) if b.queryId else None
    if s is None or s.running is None:
        return {"ok": False}
    s.running.cancelled.set()
    await run_in_threadpool(s.provider.cancel)
    return {"ok": True}


@router.post("/close")
async def close(b: CloseBody, request: Request):
    guard(request)
    n = 0
    if b.sessionId:
        n += int(await run_in_threadpool(SESSIONS.close, b.sessionId))
    if b.connectionId:
        n += await run_in_threadpool(SESSIONS.close_connection, b.connectionId)
    return {"closed": n}


@router.get("/sessions")
async def sessions(request: Request):
    guard(request)
    return {"sessions": SESSIONS.list()}


def _close_all() -> None:
    import sys
    mod = sys.modules.get(f"{__package__}.dbstudio.sessions")
    if mod is not None:  # never loaded: nothing is open
        mod.SESSIONS.close_all()


router.add_event_handler("shutdown", _close_all)
