"""Database Studio routes (studio/db_routes.py) with SQLite and DuckDB end to end: test connection,
schema tree, queries with several result sets, row limit, time limit, cancel, read-only refusal,
confirmation of destructive statements, secrets in the keychain, idle and shutdown closing, and the
guards: never on the public server, not for paired websites, not on a remote runner."""
import json
import os
import sqlite3
import sys
import threading
import time

import pytest
from fastapi import APIRouter, FastAPI
from fastapi.testclient import TestClient

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "connect"))

from connectors.secrets_store import SecretStore  # noqa: E402
from engine_guard import EngineGuard  # noqa: E402
from fakes import FakeKeyring  # noqa: E402
from public_guard import NEVER_PUBLIC, PublicGuard  # noqa: E402
from studio import db_routes  # noqa: E402
from studio.dbstudio import sessions as sessions_mod  # noqa: E402
from studio.dbstudio.sessions import SESSIONS  # noqa: E402

Q = "/api/studio/db/query"


def make_app(pair=False):
    app = FastAPI()
    api = APIRouter(prefix="/api/studio")
    api.include_router(db_routes.router)
    app.include_router(api)
    if pair:
        @app.middleware("http")
        async def paired(request, call_next):
            request.scope["devvy_auth"] = "pair"
            return await call_next(request)
    return app


@pytest.fixture
def kr():
    return FakeKeyring()


@pytest.fixture
def client(tmp_path, monkeypatch, kr):
    monkeypatch.delenv("DEVVY_PUBLIC", raising=False)
    monkeypatch.delenv("DEVVY_ENGINE_REMOTE", raising=False)
    db_routes.set_store_for_tests(SecretStore(backend=kr, directory=tmp_path / "databases", service=db_routes.SERVICE))
    with TestClient(make_app()) as c:
        yield c
    SESSIONS.close_all()
    db_routes.set_store_for_tests(None)


@pytest.fixture
def dbfile(tmp_path):
    f = tmp_path / "shop.db"
    con = sqlite3.connect(f)
    con.executescript("""
        CREATE TABLE teams(id INTEGER PRIMARY KEY, name TEXT);
        CREATE TABLE users(id INTEGER PRIMARY KEY, name TEXT NOT NULL, team_id INT REFERENCES teams(id), photo BLOB);
        CREATE VIEW named AS SELECT name FROM users;
        INSERT INTO teams VALUES (1, 'core');
    """)
    con.executemany("INSERT INTO users(name, team_id) VALUES (?, 1)", [(f"user {i} ünï",) for i in range(2500)])
    con.execute("UPDATE users SET photo = x'89504e47' WHERE id = 1")
    con.commit()
    con.close()
    return str(f)


def conn(dbfile, **kw):
    return {"id": "c_sqlite", "kind": "sqlite", "name": "Shop", "file": dbfile, **kw}


def q(client, c, sql, **kw):
    r = client.post(Q, json={"sessionId": kw.pop("sid", "tab1"), "queryId": kw.pop("qid", "q1"), "connection": c, "sql": sql, **kw})
    return r


# ------------------------------------------------------------------------------------ SQLite

def test_sqlite_connect_browse_query(client, dbfile):
    c = conn(dbfile)
    r = client.post("/api/studio/db/test", json={"connection": c}).json()
    assert r["ok"] and r["version"].startswith("SQLite")
    assert client.get("/api/studio/db/providers").json()["available"]["sqlite"] is True

    tree = lambda path: client.post("/api/studio/db/tree", json={"sessionId": "schema", "connection": c, "path": path}).json()["nodes"]  # noqa: E731
    assert [n["name"] for n in tree([])] == ["main"]
    assert [(n["name"], n["kind"]) for n in tree(["main"])] == [("teams", "table"), ("users", "table"), ("named", "view")]
    cols = {n["name"]: n for n in tree(["main", "users"])}
    assert cols["id"]["pk"] and cols["name"]["notNull"] and cols["team_id"]["fk"] == "teams.id" and cols["name"]["detail"] == "TEXT"

    out = q(client, c, "SELECT id, name, photo FROM users ORDER BY id; SELECT count(*) AS n FROM users;\n"
                       "UPDATE users SET name = 'x' WHERE id = 2", limit=100).json()
    a, b, s = out["results"]
    assert a["columns"] == [{"name": "id", "type": ""}, {"name": "name", "type": ""}, {"name": "photo", "type": ""}]
    assert a["rowCount"] == 100 and a["truncated"] and "row limit" in a["notice"]
    assert a["rows"][0] == [1, "user 0 ünï", "\\x89504e47"]
    assert b["rows"] == [[2500]] and not b["truncated"]
    assert s["kind"] == "status" and s["affected"] == 1
    assert out["ms"] >= 0 and "error" not in out


def test_sqlite_default_row_limit_and_max(client, dbfile):
    out = q(client, conn(dbfile), "select * from users").json()["results"][0]
    assert out["rowCount"] == 1000 and out["truncated"]
    out = q(client, conn(dbfile), "select * from users", limit=10_000_000).json()["results"][0]
    assert out["rowCount"] == 2500 and not out["truncated"]


def test_sqlite_errors_are_the_servers_message(client, dbfile):
    out = q(client, conn(dbfile), "select 1; select * from nope; select 2").json()
    assert len(out["results"]) == 1
    assert out["error"]["message"] == "no such table: nope" and out["error"]["index"] == 1
    r = client.post("/api/studio/db/test", json={"connection": conn("/no/such/file.db")})
    assert r.status_code == 400 and "was not found" in r.json()["detail"]
    r = client.post("/api/studio/db/test", json={"connection": conn(dbfile, password="x")})
    assert r.status_code == 422 and "secure store" in r.json()["detail"]
    assert q(client, conn(dbfile), "  -- nothing\n ; ").json()["detail"].startswith("There is nothing to run")


def test_destructive_statements_need_confirmation(client, dbfile):
    c = conn(dbfile)
    for sql, why in [("DELETE FROM users", "DELETE without WHERE"), ("update users set name = 'a'", "UPDATE without WHERE"),
                     ("DROP TABLE teams", "DROP TABLE"), ("select 1; delete from users -- where id = 1", "DELETE without WHERE")]:
        r = q(client, c, sql).json()
        assert "needsConfirm" in r and why in r["needsConfirm"][0]["reason"], sql
    # Nothing ran.
    assert q(client, c, "select count(*) from users").json()["results"][0]["rows"] == [[2500]]
    assert "needsConfirm" not in q(client, c, "DELETE FROM users WHERE id > 2400").json()
    r = q(client, c, "DELETE FROM users", confirmed=True).json()
    assert r["results"][0]["affected"] == 2400


def test_read_only_is_refused_by_the_engine_and_by_sqlite(client, dbfile):
    c = conn(dbfile, readOnly=True)
    r = q(client, c, "select 1; insert into teams values (2, 'b')")
    assert r.status_code == 403 and "read-only" in r.json()["detail"] and "insert into teams" in r.json()["detail"]
    assert q(client, c, "WITH x AS (SELECT 1) SELECT * FROM x; EXPLAIN QUERY PLAN SELECT 1; PRAGMA table_info(users)").status_code == 200
    assert q(client, c, "explain analyze delete from users where id = 1").status_code == 403
    # The session itself is read-only too (mode=ro and query_only), in case a write passed the check.
    from studio.dbstudio.base import RunOpts, DbError
    from studio.dbstudio.sqlite_provider import SqliteProvider
    p = SqliteProvider(c, {})
    p.open()
    try:
        with pytest.raises(DbError, match="readonly|read-only|attempt to write"):
            p.run("insert into teams values (3, 'c')", RunOpts())
    finally:
        p.close()


def test_time_limit_and_cancel(client, dbfile):
    c = conn(dbfile)
    forever = "WITH RECURSIVE r(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM r) SELECT count(*) FROM r"
    t0 = time.monotonic()
    out = q(client, c, forever, timeout=0.3).json()
    assert time.monotonic() - t0 < 5
    assert out["error"]["status"] == 408 and "time limit (0.3 s)" in out["error"]["message"]

    got = {}
    th = threading.Thread(target=lambda: got.update(q(client, c, forever, sid="tab2", qid="long", timeout=60).json()))
    th.start()
    for _ in range(100):
        if any(s["busy"] for s in client.get("/api/studio/db/sessions").json()["sessions"]):
            break
        time.sleep(0.02)
    # A second query in the same tab waits its turn: refused while the first runs.
    assert q(client, c, "select 1", sid="tab2", qid="other").status_code == 409
    assert client.post("/api/studio/db/cancel", json={"queryId": "long"}).json() == {"ok": True}
    th.join(10)
    assert got["error"]["status"] == 499 and "cancelled" in got["error"]["message"]
    assert client.post("/api/studio/db/cancel", json={"queryId": "long"}).json() == {"ok": False}


def test_explain(client, dbfile):
    rows = q(client, conn(dbfile), "select * from users where id = 3", explain=True).json()["results"][0]["rows"]
    assert any("SEARCH users" in str(r) for r in rows)


def test_sessions_close_on_request_idle_change_and_shutdown(client, dbfile, monkeypatch):
    c = conn(dbfile)
    q(client, c, "select 1", sid="a")
    q(client, c, "select 1", sid="b")
    q(client, {**c, "id": "other"}, "select 1", sid="c")
    ids = lambda: sorted(s["sessionId"] for s in client.get("/api/studio/db/sessions").json()["sessions"])  # noqa: E731
    assert ids() == ["a", "b", "c"]
    assert client.post("/api/studio/db/close", json={"sessionId": "a"}).json() == {"closed": 1}
    assert client.post("/api/studio/db/close", json={"connectionId": "c_sqlite"}).json() == {"closed": 1}
    assert ids() == ["c"]
    # Idle: closed by the reaper after the connection's idle timeout.
    s = SESSIONS.find("c")
    assert SESSIONS.reap(now=time.monotonic() + 10) == 0
    assert SESSIONS.reap(now=s.last_used + sessions_mod.IDLE_DEFAULT + 1) == 1 and ids() == []
    # Settings changed: the next request opens a new connection.
    q(client, c, "select 1", sid="d")
    first = SESSIONS.find("d").provider
    q(client, {**c, "readOnly": True}, "select 1", sid="d")
    assert SESSIONS.find("d").provider is not first and first.conn is None


def test_engine_shutdown_closes_every_connection(tmp_path, dbfile, monkeypatch, kr):
    monkeypatch.delenv("DEVVY_PUBLIC", raising=False)
    db_routes.set_store_for_tests(SecretStore(backend=kr, directory=tmp_path / "d", service=db_routes.SERVICE))
    with TestClient(make_app()) as c:
        q(c, conn(dbfile), "select 1", sid="x")
        p = SESSIONS.find("x").provider
    assert SESSIONS.find("x") is None and p.conn is None
    db_routes.set_store_for_tests(None)


# ------------------------------------------------------------------------------------ secrets

def test_secrets_live_in_the_keychain_and_never_come_back(client, kr, dbfile):
    r = client.put("/api/studio/db/secrets/c_pg", json={"put": {"password": "s3cret", "sshPassphrase": "pp"}}).json()
    assert r["has"] == {"password": True, "sshPassword": False, "sshPrivateKey": False, "sshPassphrase": True}
    assert r["stored"] == "encrypted-file" and r["kind"] == "encrypted-file"
    assert list(kr.data) == [("Devvy Studio", "vault-key")]          # one keychain item, the vault key
    got = client.get("/api/studio/db/secrets/c_pg").json()
    assert got["has"]["password"] and "s3cret" not in json.dumps(got)
    assert db_routes.load_secrets("c_pg") == {"password": "s3cret", "sshPassphrase": "pp"}
    client.put("/api/studio/db/secrets/c_pg", json={"delete": ["sshPassphrase"]})
    assert db_routes.load_secrets("c_pg") == {"password": "s3cret"}
    assert client.post("/api/studio/db/secrets/c_pg/copy", json={"to": "c_pg2"}).json()["has"]["password"]
    assert db_routes.load_secrets("c_pg2") == {"password": "s3cret"}
    assert client.delete("/api/studio/db/secrets/c_pg").json() == {"ok": True}
    assert db_routes.load_secrets("c_pg") == {}
    assert client.put("/api/studio/db/secrets/c_pg", json={"put": {"token": "x"}}).status_code == 422
    assert client.put("/api/studio/db/secrets/bad id!", json={"put": {}}).status_code in (404, 422)


def test_saving_a_password_closes_open_sessions(client, dbfile):
    q(client, conn(dbfile), "select 1", sid="z")
    client.put("/api/studio/db/secrets/c_sqlite", json={"put": {"password": "new"}})
    assert SESSIONS.find("z") is None


# ------------------------------------------------------------------------------------ guards

def test_never_public(tmp_path, monkeypatch, dbfile):
    assert "db" in NEVER_PUBLIC
    g = PublicGuard(make_app(), allow=["db", "pdf"], max_upload_mb=1, uploads_per_hour=0, trust_proxy=False)
    assert not g.allowed("/api/studio/db/query") and not g.allowed("/api/studio/db") and g.allowed("/api/studio/pdf/merge")
    c = TestClient(g)
    for path in ("/api/studio/db/query", "/api/studio/db/test", "/api/studio/db/tree"):
        assert c.post(path, content=b"{}", headers={"content-type": "application/json"}).status_code == 404
    assert c.get("/api/studio/db/providers").status_code == 404
    # The routes refuse in public mode on their own as well.
    monkeypatch.setenv("DEVVY_PUBLIC", "1")
    c = TestClient(make_app())
    assert c.get("/api/studio/db/providers").status_code == 404
    assert q(c, conn(dbfile), "select 1").status_code == 404


def test_not_on_a_remote_runner_nor_for_paired_websites(monkeypatch, dbfile):
    monkeypatch.delenv("DEVVY_PUBLIC", raising=False)
    monkeypatch.setenv("DEVVY_ENGINE_REMOTE", "1")
    assert TestClient(make_app()).get("/api/studio/db/providers").status_code == 404
    monkeypatch.delenv("DEVVY_ENGINE_REMOTE")
    r = q(TestClient(make_app(pair=True)), conn(dbfile), "select 1")
    assert r.status_code == 403 and "desktop app" in r.json()["detail"]


def test_engine_key_required():
    app = EngineGuard(make_app(), key="k" * 32, remote_mode=False, pairing_on=False)
    c = TestClient(app, base_url="http://127.0.0.1:8001")
    assert c.get("/api/studio/db/providers").status_code == 401
    assert c.get("/api/studio/db/providers", headers={"X-Devvy-Key": "k" * 32}).status_code == 200


def test_server_mounts_the_routes():
    from studio import _MODULES
    assert "db_routes" in _MODULES


# ------------------------------------------------------------------------------------ DuckDB

@pytest.fixture
def files(tmp_path):
    # DuckDB is an engine add-on (addons.py); these run where it is installed (pip install duckdb==2.0.1).
    duckdb = pytest.importorskip("duckdb")
    (tmp_path / "orders.csv").write_text("id,amount,customer\n1,9.5,Ann\n2,3,Bob\n3,12.25,Ann\n", encoding="utf-8")
    (tmp_path / "events.json").write_text(json.dumps([{"event": "open", "n": 1}, {"event": "close", "n": 2}]), encoding="utf-8")
    con = duckdb.connect()
    con.execute(f"COPY (SELECT range AS i, range * 2 AS twice FROM range(5)) TO '{tmp_path / 'nums.parquet'}' (FORMAT parquet)")
    con.close()
    import openpyxl
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Stock"
    ws.append(["sku", "qty"])
    ws.append(["A-1", 4])
    ws.append(["B-2", 0])
    wb.save(tmp_path / "2024 stock.xlsx")
    return tmp_path


def test_duckdb_queries_files(client, files):
    c = {"id": "c_duck", "kind": "duckdb", "files": [str(files / n) for n in ("orders.csv", "events.json", "nums.parquet", "2024 stock.xlsx")]}
    assert client.post("/api/studio/db/test", json={"connection": c}).json()["version"].startswith("DuckDB")
    tree = lambda path: client.post("/api/studio/db/tree", json={"sessionId": "s", "connection": c, "path": path}).json()["nodes"]  # noqa: E731
    assert [n["name"] for n in tree([])] == ["memory"]
    assert [n["name"] for n in tree(["memory"])] == ["main"]
    views = {n["name"]: n for n in tree(["memory", "main"])}
    assert set(views) == {"orders", "events", "nums", "t_2024_stock"} and views["orders"]["detail"] == "orders.csv"
    assert [(n["name"], n["detail"]) for n in tree(["memory", "main", "orders"])] == [("id", "BIGINT"), ("amount", "DOUBLE"), ("customer", "VARCHAR")]

    out = q(client, c, "SELECT customer, sum(amount) AS total FROM orders GROUP BY 1 ORDER BY 1;\n"
                       "SELECT * FROM events; SELECT sum(twice) FROM nums; SELECT * FROM t_2024_stock WHERE qty > 0").json()
    a, b, n, x = out["results"]
    assert a["rows"] == [["Ann", 21.75], ["Bob", 3.0]] and a["columns"][1]["type"] == "DOUBLE"
    assert b["rows"] == [["open", 1], ["close", 2]]
    assert n["rows"] == [[20]]
    assert x["rows"] == [["A-1", 4]]
    big = q(client, c, "SELECT * FROM range(1000000)", limit=50).json()["results"][0]
    assert big["rowCount"] == 50 and big["truncated"]
    assert q(client, c, "select * from missing").json()["error"]["message"].startswith("Catalog Error")


def test_duckdb_database_file_read_only(client, files):
    path = files / "w.duckdb"
    c = {"id": "c_w", "kind": "duckdb", "file": str(path)}
    assert "error" not in q(client, c, "CREATE TABLE t(a INT); INSERT INTO t VALUES (1), (2)").json()
    client.post("/api/studio/db/close", json={"connectionId": "c_w"})
    ro = {**c, "readOnly": True}
    assert q(client, ro, "INSERT INTO t VALUES (3)").status_code == 403
    assert q(client, ro, "SELECT sum(a) FROM t").json()["results"][0]["rows"] == [[3]]
    from studio.dbstudio.base import DbError, RunOpts
    from studio.dbstudio.duckdb_provider import DuckDbProvider
    p = DuckDbProvider(ro, {})
    p.open()
    try:
        with pytest.raises(DbError, match="read-only|read only"):
            p.run("INSERT INTO t VALUES (4)", RunOpts())
    finally:
        p.close()


def test_duckdb_rejects_unknown_file_types(client, files):
    (files / "notes.docx").write_bytes(b"PK")
    r = client.post("/api/studio/db/test", json={"connection": {"id": "c", "kind": "duckdb", "files": [str(files / "notes.docx")]}})
    assert r.status_code == 400 and "CSV, TSV, JSON" in r.json()["detail"]
