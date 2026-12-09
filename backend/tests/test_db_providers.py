"""Database Studio providers without servers: the SQL splitter and classifier, ClickHouse against a
fake HTTP server (also through an SSH tunnel), PostgreSQL and MySQL against fakes of their driver
(pg8000, PyMySQL), MongoDB and Redis against fake clients. Covers streaming and the row limit, the
time limit, cancel reaching the server (pg_cancel_backend, KILL QUERY, ClickHouse KILL QUERY),
read-only sessions, reconnecting after a dropped connection, connection limits, and the add-on
download (checksum, unsafe paths, sys.path)."""
import hashlib
import io
import json
import os
import re
import socket
import sys
import threading
import time
import types
import zipfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

import pytest
from fastapi import APIRouter, FastAPI
from fastapi.testclient import TestClient

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "connect"))

import addons  # noqa: E402
from connectors.secrets_store import SecretStore  # noqa: E402
from fakes import FakeKeyring  # noqa: E402
from studio import addons_routes, db_routes  # noqa: E402
from studio.dbstudio import available, sessions as sessions_mod, sqltext  # noqa: E402
from studio.dbstudio.base import DbError, RunOpts, jsonable  # noqa: E402
from studio.dbstudio.sessions import SESSIONS  # noqa: E402

Q = "/api/studio/db/query"


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.delenv("DEVVY_PUBLIC", raising=False)
    monkeypatch.delenv("DEVVY_ENGINE_REMOTE", raising=False)
    monkeypatch.setenv("DEVVY_DATA_DIR", str(tmp_path / "data"))
    db_routes.set_store_for_tests(SecretStore(backend=FakeKeyring(), directory=tmp_path / "k", service=db_routes.SERVICE))
    app = FastAPI()
    api = APIRouter(prefix="/api/studio")
    api.include_router(db_routes.router)
    api.include_router(addons_routes.router)
    app.include_router(api)
    with TestClient(app) as c:
        yield c
    SESSIONS.close_all()
    db_routes.set_store_for_tests(None)


def query(client, conn, sql, **kw):
    return client.post(Q, json={"sessionId": kw.pop("sid", "t"), "queryId": kw.pop("qid", "q"), "connection": conn, "sql": sql, **kw}).json()


# ------------------------------------------------------------------------------------ SQL text

def test_split_respects_quotes_comments_and_dollar_quotes():
    sql = ("select ';' as a; -- c;\ninsert into t values ('it''s; ok', $$x;y$$, $f$z;$f$);\n"
           "/* ; */ select \"a;b\" from `t;`; select 1 # c;\n;")
    got = sqltext.split_statements(sql, hash_comments=True)
    assert len(got) == 4 and got[1].endswith("$f$z;$f$)") and got[3].startswith("select 1")
    assert len(sqltext.split_statements("select '# x; y'; select 2", hash_comments=True)) == 2
    assert sqltext.split_statements(" ; -- nothing\n") == []


@pytest.mark.parametrize("sql,read", [
    ("SELECT 1", True), ("with a as (select 1) select * from a", True), ("WITH a AS (SELECT 1) DELETE FROM t", False),
    ("explain select 1", True), ("EXPLAIN (ANALYZE, BUFFERS) DELETE FROM t", False), ("explain analyze select 1", True),
    ("show tables", True), ("describe t", True), ("pragma table_info(t)", True), ("pragma journal_mode = wal", False),
    ("select * into new_t from t", False), ("insert into t select 1", False), ("CREATE TABLE x(a int)", False),
    ("/* hi */ select 1", True), ("vacuum", False), ("copy t to stdout", False), ("values (1)", True),
])
def test_read_classification(sql, read):
    assert sqltext.is_read(sql) is read


@pytest.mark.parametrize("sql,needs", [
    ("DELETE FROM t", True), ("delete from t where id = 1", False), ("UPDATE t SET a = 1", True),
    ("update t set a = (select max(b) from u where u.id = 1)", True), ("update t set a = 1 where b", False),
    ("drop table t", True), ("DROP DATABASE prod", True), ("truncate t", True), ("alter table t drop column a", True),
    ("alter table t add column a int", False), ("select 'delete from t'", False), ("insert into t values (1)", False),
])
def test_destructive(sql, needs):
    assert (sqltext.destructive(sql) is not None) is needs


def test_jsonable():
    import datetime
    import decimal
    import uuid
    assert jsonable(2 ** 60) == str(2 ** 60) and jsonable(5) == 5
    assert jsonable(float("nan")) == "nan" and jsonable(decimal.Decimal("1.10")) == "1.10"
    assert jsonable(datetime.date(2024, 1, 2)) == "2024-01-02" and jsonable(b"\x01\xff") == "\\x01ff"
    assert jsonable(uuid.UUID(int=1)).endswith("0001") and jsonable({"a": [b"\x00"]}) == {"a": ["\\x00"]}
    assert jsonable("x" * 100_000).endswith("(100,000 characters)")


# ------------------------------------------------------------------------------------ ClickHouse

class CH:
    """A small ClickHouse HTTP interface: enough of system.*, numbers(), errors, readonly and KILL QUERY."""

    def __init__(self):
        self.requests, self.killed = [], set()
        outer = self

        class H(BaseHTTPRequestHandler):
            protocol_version = "HTTP/1.1"

            def log_message(self, *a):
                pass

            def reply(self, status, body=b"", headers=None, chunks=None):
                self.send_response(status)
                for k, v in (headers or {}).items():
                    self.send_header(k, v)
                if chunks is None:
                    self.send_header("Content-Length", str(len(body)))
                    self.end_headers()
                    self.wfile.write(body)
                    return
                self.send_header("Transfer-Encoding", "chunked")
                self.end_headers()
                try:
                    for c in chunks:
                        self.wfile.write(b"%x\r\n%s\r\n" % (len(c), c))
                        self.wfile.flush()
                    self.wfile.write(b"0\r\n\r\n")
                except (BrokenPipeError, ConnectionResetError):
                    pass

            def do_POST(self):
                body = self.rfile.read(int(self.headers.get("Content-Length") or 0)).decode()
                params = {k: v[0] for k, v in parse_qs(urlparse(self.path).query).items()}
                outer.requests.append({"sql": body, "params": params, "headers": dict(self.headers)})
                if self.headers.get("X-ClickHouse-Key") != "pw":
                    return self.reply(516, b"Code: 516. DB::Exception: default: Authentication failed. (AUTHENTICATION_FAILED)")
                rows = lambda names, types, data: [json.dumps(names).encode() + b"\n", json.dumps(types).encode() + b"\n"] + [json.dumps(r).encode() + b"\n" for r in data]  # noqa: E731
                if body.startswith("KILL QUERY"):
                    outer.killed.add(params["param_qid"])
                    return self.reply(200, b"")
                if body == "SELECT version()":
                    return self.reply(200, b"".join(rows(["version()"], ["String"], [["24.8.1.1"]])))
                if "system.databases" in body:
                    return self.reply(200, b"".join(rows(["name"], ["String"], [["default"], ["system"]])))
                if "system.tables" in body:
                    return self.reply(200, b"".join(rows(["name", "engine"], ["String", "String"], [["hits", "MergeTree"], ["v", "View"]])))
                if "system.columns" in body:
                    return self.reply(200, b"".join(rows(["name", "type", "is_in_primary_key", "is_in_sorting_key"],
                                                         ["String", "String", "UInt8", "UInt8"],
                                                         [["id", "UInt64", 1, 1], ["note", "Nullable(String)", 0, 0]])))
                m = re.match(r"SELECT number FROM numbers\((\d+)\)", body)
                if m:
                    n = int(m.group(1))
                    return self.reply(200, chunks=(c for c in rows(["number"], ["UInt64"], ([str(i)] for i in range(n)))))
                if body.startswith("INSERT"):
                    if params.get("readonly") == "2":
                        return self.reply(500, b"Code: 164. DB::Exception: Cannot execute query in readonly mode. (READONLY)")
                    return self.reply(200, b"", {"X-ClickHouse-Summary": json.dumps({"written_rows": "3"})})
                if body.startswith("SELECT sleep"):
                    qid = params["query_id"]
                    t0 = time.time()
                    while qid not in outer.killed and time.time() - t0 < 10:
                        time.sleep(0.02)
                    return self.reply(500, b"Code: 394. DB::Exception: Query was cancelled. (QUERY_WAS_CANCELLED)")
                if "FORMAT TSV" in body:
                    return self.reply(200, b"a\tb\n1\t2\n")
                return self.reply(404, b"Code: 47. DB::Exception: Missing columns: 'nope' while processing query. (UNKNOWN_IDENTIFIER)")

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), H)
        self.port = self.server.server_address[1]
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def close(self):
        self.server.shutdown()
        self.server.server_close()


@pytest.fixture
def ch():
    s = CH()
    yield s
    s.close()


def ch_conn(ch, **kw):
    return {"id": "c_ch", "kind": "clickhouse", "host": "127.0.0.1", "port": ch.port, "user": "default", "database": "default", **kw}


def test_clickhouse(client, ch):
    c = ch_conn(ch)
    r = client.post("/api/studio/db/test", json={"connection": c})
    assert r.status_code == 400 and "refused the login" in r.json()["detail"] and "AUTHENTICATION_FAILED" in r.json()["detail"]
    client.put("/api/studio/db/secrets/c_ch", json={"put": {"password": "pw"}})
    assert client.post("/api/studio/db/test", json={"connection": c}).json()["version"] == "ClickHouse 24.8.1.1"
    tree = lambda p: client.post("/api/studio/db/tree", json={"sessionId": "s", "connection": c, "path": p}).json()["nodes"]  # noqa: E731
    assert [n["name"] for n in tree([])] == ["default", "system"]
    assert [(n["name"], n["kind"]) for n in tree(["default"])] == [("hits", "table"), ("v", "view")]
    cols = tree(["default", "hits"])
    assert cols[0]["pk"] and cols[1]["detail"] == "Nullable(String)" and not cols[1]["notNull"]
    assert ch.requests[-1]["params"]["param_t"] == "hits"

    out = query(client, c, "SELECT number FROM numbers(100000); INSERT INTO t VALUES (1),(2),(3); SELECT 1 FORMAT TSV", limit=50, timeout=9)
    a, b, t = out["results"]
    assert a["rowCount"] == 50 and a["truncated"] and a["rows"][0] == ["0"] and a["columns"] == [{"name": "number", "type": "UInt64"}]
    assert b["kind"] == "status" and b["affected"] == 3
    assert t["kind"] == "text" and t["rows"] == [["a\tb"], ["1\t2"]]
    p = [r for r in ch.requests if r["sql"].startswith("SELECT number")][0]["params"]
    assert p["max_execution_time"] == "9" and p["database"] == "default" and p["query_id"].startswith("devvy-") and "readonly" not in p
    err = query(client, c, "SELECT nope")["error"]
    assert "UNKNOWN_IDENTIFIER" in err["message"] and err["message"].startswith("Code: 47")


def test_clickhouse_read_only_and_cancel(client, ch):
    client.put("/api/studio/db/secrets/c_ch", json={"put": {"password": "pw"}})
    ro = ch_conn(ch, readOnly=True)
    r = client.post(Q, json={"sessionId": "t", "connection": ro, "sql": "INSERT INTO t VALUES (1)"})
    assert r.status_code == 403
    # The session is read-only on the server too (readonly=2 on every request).
    query(client, ro, "SELECT number FROM numbers(1)")
    assert ch.requests[-1]["params"]["readonly"] == "2"

    got = {}
    th = threading.Thread(target=lambda: got.update(query(client, ch_conn(ch), "SELECT sleep(3)", sid="long", qid="ql")))
    th.start()
    for _ in range(200):
        if any(r["sql"].startswith("SELECT sleep") for r in ch.requests):
            break
        time.sleep(0.01)
    assert client.post("/api/studio/db/cancel", json={"queryId": "ql"}).json()["ok"]
    th.join(10)
    assert got["error"]["status"] == 499
    assert len(ch.killed) == 1 and next(iter(ch.killed)).startswith("devvy-")  # KILL QUERY for that query id


def test_clickhouse_time_limit_kills_the_query(client, ch):
    client.put("/api/studio/db/secrets/c_ch", json={"put": {"password": "pw"}})
    t0 = time.monotonic()
    out = query(client, ch_conn(ch), "SELECT sleep(3)", timeout=0.2)
    assert out["error"]["status"] == 408 and time.monotonic() - t0 < 6 and ch.killed


class FakeTransport:
    """paramiko's transport, as the tunnel uses it: a channel is a socket to where the server would connect."""

    def __init__(self, ch_port):
        self.ch_port, self.opened = ch_port, []

    def set_keepalive(self, n):
        pass

    def is_active(self):
        return True

    def open_channel(self, kind, dest, src, timeout=None):
        self.opened.append((kind, dest))
        assert kind == "direct-tcpip" and dest == ("db.internal", 8123)
        return socket.create_connection(("127.0.0.1", self.ch_port))


def test_ssh_tunnel(client, ch, monkeypatch):
    from studio import ssh_routes
    transport = FakeTransport(ch.port)
    seen = {}

    class FakeSsh:
        def get_transport(self):
            return transport

        def close(self):
            seen["closed"] = True

    def fake_connect(target):
        seen["target"] = target
        return FakeSsh()
    monkeypatch.setattr(ssh_routes, "_connect", fake_connect)
    client.put("/api/studio/db/secrets/c_ch", json={"put": {"password": "pw", "sshPassword": "sshpw"}})
    c = {"id": "c_ch", "kind": "clickhouse", "host": "db.internal", "port": 8123,
         "ssh": {"enabled": True, "host": "bastion", "port": 2222, "user": "me", "auth": "password"}}
    r = client.post("/api/studio/db/test", json={"connection": c}).json()
    assert r["tunnel"] and r["version"] == "ClickHouse 24.8.1.1" and seen["closed"]
    t = seen["target"]
    assert (t.host, t.port, t.user, t.auth, t.password) == ("bastion", 2222, "me", "password", "sshpw")
    assert ch.requests[-1]["headers"]["Host"] == "db.internal:8123" and transport.opened
    r = client.post("/api/studio/db/test", json={"connection": {**c, "ssh": {"enabled": True}}})
    assert r.status_code == 400 and "SSH server" in r.json()["detail"]


# ------------------------------------------------------------------------------------ PostgreSQL (pg8000 fake)

class PgLog:
    def __init__(self):
        self.sql, self.conns, self.drop_next = [], 0, False


def fake_pg(log: PgLog):
    mod = types.ModuleType("pg8000")
    dbapi = types.ModuleType("pg8000.dbapi")

    class Error(Exception):
        pass

    class DatabaseError(Error):
        pass

    class InterfaceError(Error):
        pass

    class Conn:
        def __init__(self, **kw):
            if kw.get("password") != "pw":
                raise DatabaseError({"S": "FATAL", "C": "28P01", "M": f'password authentication failed for user "{kw["user"]}"'})
            log.conns += 1
            self.kw, self.autocommit, self.closed = kw, False, False
            self.pid = 4000 + log.conns
            self._usock = socket.socket()

        def cursor(self):
            return Cur(self)

        def close(self):
            self.closed = True
            self._usock.close()

    class Cur:
        def __init__(self, conn):
            self.c, self.description, self.rows, self.rowcount = conn, None, [], -1

        def execute(self, sql, args=()):
            log.sql.append((self.c.pid, sql, args))
            self.description, self.rows = None, []
            if log.drop_next and not sql.startswith("SET"):
                log.drop_next = False
                raise InterfaceError("network error: connection reset")
            if sql.startswith("SELECT pg_backend_pid()"):
                self.description, self.rows = [("pid", 23), ("db", 19)], [(self.c.pid, self.c.kw["database"] or "app")]
            elif sql == "SELECT version()":
                self.description, self.rows = [("version", 25)], [("PostgreSQL 16.3",)]
            elif sql.startswith("DECLARE"):
                if "boom" in sql:
                    raise DatabaseError({"S": "ERROR", "C": "42P01", "M": 'relation "boom" does not exist', "P": "15"})
                if "pg_sleep" in sql:
                    deadline = time.time() + 10
                    while time.time() < deadline and not any(s.startswith("SELECT pg_cancel_backend") for _, s, _ in log.sql):
                        time.sleep(0.01)
                    raise DatabaseError({"S": "ERROR", "C": "57014", "M": "canceling statement due to user request"})
                self.c.fetched = 0
            elif sql.startswith("FETCH FORWARD"):
                n = int(sql.split()[2])
                start = self.c.fetched
                end = min(1200, start + n)
                self.c.fetched = end
                self.description, self.rows = [("n", 23), ("label", 25)], [(i, f"row {i}") for i in range(start, end)]
            elif sql.startswith("insert") or sql.startswith("delete"):
                self.rowcount = 3
            elif "pg_database" in sql:
                self.description, self.rows = [("datname", 19)], [("app",), ("other",)]
            elif "pg_namespace WHERE nspname NOT" in sql:
                self.description, self.rows = [("nspname", 19)], [("public",), ("sales",)]
            elif "pg_class c JOIN" in sql and "relkind IN" in sql:
                self.description, self.rows = [("relname", 19), ("relkind", 18)], [("orders", "r"), ("totals", "m")]
            elif "format_type" in sql:
                self.description, self.rows = [("a", 19)] * 5, [("id", "bigint", True, True, None), ("customer_id", "integer", False, False, "customers.id")]

        def fetchone(self):
            return self.rows[0] if self.rows else None

        def fetchall(self):
            r, self.rows = self.rows, []
            return r

        def fetchmany(self, n):
            r, self.rows = self.rows[:n], self.rows[n:]
            return r

        def close(self):
            pass

    dbapi.connect = lambda **kw: Conn(**kw)
    dbapi.DatabaseError, dbapi.InterfaceError = DatabaseError, InterfaceError
    mod.dbapi = dbapi
    return mod, dbapi


@pytest.fixture
def pg(monkeypatch, client):
    log = PgLog()
    mod, dbapi = fake_pg(log)
    monkeypatch.setitem(sys.modules, "pg8000", mod)
    monkeypatch.setitem(sys.modules, "pg8000.dbapi", dbapi)
    client.put("/api/studio/db/secrets/c_pg", json={"put": {"password": "pw"}})
    return log


PG = {"id": "c_pg", "kind": "postgres", "host": "db", "port": 5432, "user": "app", "database": "app"}


def test_postgres_streams_with_a_server_cursor(client, pg):
    assert client.post("/api/studio/db/test", json={"connection": PG}).json()["version"] == "PostgreSQL 16.3"
    out = query(client, PG, "select n, label from big", limit=700, timeout=5)["results"][0]
    assert out["rowCount"] == 700 and out["truncated"] and out["columns"] == [{"name": "n", "type": "int4"}, {"name": "label", "type": "text"}]
    sql = [s for _, s, _ in pg.sql]
    i = sql.index("BEGIN")
    assert sql[i - 1] == "SET statement_timeout = 5000"
    assert sql[i + 1] == "DECLARE devvy_rows NO SCROLL CURSOR FOR select n, label from big"
    assert sql[i + 2:i + 4] == ["FETCH FORWARD 500 FROM devvy_rows"] * 2  # two batches, never the whole result
    assert sql[i + 4:i + 6] == ["CLOSE devvy_rows", "COMMIT"]
    st = query(client, PG, "insert into t values (1)")["results"][0]
    assert st["kind"] == "status" and st["affected"] == 3
    err = query(client, PG, "select * from boom")["error"]["message"]
    assert err == 'relation "boom" does not exist (at character 15) [42P01]'
    assert "ROLLBACK" in [s for _, s, _ in pg.sql]
    r = client.post("/api/studio/db/test", json={"connection": PG, "secrets": {"password": "wrong"}})
    assert r.status_code == 400 and "password authentication failed" in r.json()["detail"]


def test_postgres_tree_read_only_and_cancel(client, pg):
    tree = lambda p: client.post("/api/studio/db/tree", json={"sessionId": "s", "connection": PG, "path": p}).json()["nodes"]  # noqa: E731
    assert [(n["name"], n["detail"]) for n in tree([])] == [("app", "connected"), ("other", "")]
    assert [n["name"] for n in tree(["app"])] == ["public", "sales"]
    assert [(n["name"], n["kind"], n["detail"]) for n in tree(["app", "public"])] == [("orders", "table", ""), ("totals", "view", "materialized")]
    cols = tree(["app", "public", "orders"])
    assert cols[0]["pk"] and cols[1]["fk"] == "customers.id"
    n = pg.conns
    tree(["other"])  # another database: its own connection
    assert pg.conns == n + 1

    ro = {**PG, "readOnly": True}
    query(client, ro, "select 1", sid="ro")
    assert "SET SESSION CHARACTERISTICS AS TRANSACTION READ ONLY" in [s for _, s, _ in pg.sql]

    got = {}
    th = threading.Thread(target=lambda: got.update(query(client, PG, "select pg_sleep(5)", sid="long", qid="ql")))
    th.start()
    for _ in range(300):
        if any("pg_sleep" in s for _, s, _ in pg.sql):
            break
        time.sleep(0.01)
    assert client.post("/api/studio/db/cancel", json={"queryId": "ql"}).json()["ok"]
    th.join(10)
    assert got["error"]["status"] == 499
    pid = next(p for p, s, _ in pg.sql if "pg_sleep" in s)
    assert ("SELECT pg_cancel_backend(%s)", (pid,)) in [(s, a) for _, s, a in pg.sql]  # cancelled on the server


def test_postgres_reconnects_after_a_dropped_connection(client, pg):
    query(client, PG, "select 1 as n", sid="r")
    before = pg.conns
    pg.drop_next = True
    out = query(client, PG, "select n from big", sid="r", limit=5)
    assert out["results"][0]["rowCount"] == 5 and "reopened" in out["notice"] and pg.conns == before + 1
    # A write is not run again: it may have been applied.
    pg.drop_next = True
    out = query(client, PG, "insert into t values (1)", sid="r")
    assert out["error"]["reconnected"] and "not run again" in out["error"]["message"]
    assert sum(1 for _, s, _ in pg.sql if s.startswith("insert")) == 1
    # The next run works on the new connection.
    assert query(client, PG, "insert into t values (2)", sid="r")["results"][0]["affected"] == 3


def test_connection_limit_per_database(client, pg, monkeypatch):
    monkeypatch.setattr(sessions_mod, "MAX_PER_CONNECTION", 2)
    for sid in ("a", "b", "c"):
        query(client, PG, "select 1", sid=sid)
    open_ = [s["sessionId"] for s in client.get("/api/studio/db/sessions").json()["sessions"] if s["connectionId"] == "c_pg"]
    assert sorted(open_) == ["b", "c"]  # the least recently used one was closed


# ------------------------------------------------------------------------------------ MySQL (PyMySQL fake)

def fake_mysql(log):
    mod = types.ModuleType("pymysql")
    err = types.ModuleType("pymysql.err")
    cursors = types.ModuleType("pymysql.cursors")

    class MySQLError(Exception):
        pass

    class OperationalError(MySQLError):
        pass
    err.MySQLError, err.OperationalError = MySQLError, OperationalError

    class SSCursor:
        pass
    cursors.SSCursor = SSCursor

    class Cur:
        def __init__(self, conn):
            self.c, self.description, self.rowcount, self.it = conn, None, -1, iter(())

        def __enter__(self):
            return self

        def __exit__(self, *a):
            self.close()

        def execute(self, sql, args=None):
            log["sql"].append((self.c.tid, sql))
            self.description = None
            if sql.startswith("KILL QUERY"):
                log["killed"].append(int(sql.split()[-1]))
            elif "FROM big" in sql:
                self.description = [("n", 8, None, None, None, None, None)]
                self.it = iter([(i,) for i in range(100_000)])
            elif sql.startswith("select * from missing"):
                raise MySQLError(1146, "Table 'shop.missing' doesn't exist")
            elif sql.startswith("SHOW DATABASES"):
                self.description, self.it = [("Database", 253)], iter([("shop",), ("mysql",)])
            elif sql.startswith("update"):
                self.rowcount = 2

        def fetchmany(self, n):
            out = []
            for _ in range(n):
                try:
                    out.append(next(self.it))
                except StopIteration:
                    break
            return out

        def fetchall(self):
            return list(self.it)

        def close(self):
            if self.description and "FROM big" in log["sql"][-1][1] and self.c.tid not in log["killed"]:
                raise AssertionError("closing an unbuffered cursor before KILL QUERY would read every remaining row")

    class Conn:
        def __init__(self, **kw):
            log["conns"] += 1
            self.kw, self.tid, self.open = kw, 70 + log["conns"], True

        def get_server_info(self):
            return "8.0.36"

        def thread_id(self):
            return self.tid

        def cursor(self, cls=None):
            return Cur(self)

        def close(self):
            self.open = False

        def _force_close(self):
            self.open = False

    mod.connect = lambda **kw: Conn(**kw)
    mod.err, mod.cursors = err, cursors
    return mod, err, cursors


def test_mysql(client, monkeypatch):
    log = {"sql": [], "killed": [], "conns": 0}
    mod, err, cursors = fake_mysql(log)
    monkeypatch.setitem(sys.modules, "pymysql", mod)
    monkeypatch.setitem(sys.modules, "pymysql.err", err)
    monkeypatch.setitem(sys.modules, "pymysql.cursors", cursors)
    c = {"id": "c_my", "kind": "mysql", "host": "db", "user": "root", "database": "shop", "readOnly": True, "tls": {"mode": "require"}}
    assert client.post("/api/studio/db/test", json={"connection": c}).json()["version"] == "MySQL 8.0.36"
    out = query(client, c, "# a comment\nSELECT n FROM big", limit=10, timeout=7)["results"][0]
    assert out["rowCount"] == 10 and out["truncated"] and out["columns"] == [{"name": "n", "type": "bigint"}]
    sql = [s for _, s in log["sql"]]
    assert "SET SESSION TRANSACTION READ ONLY" in sql and "SET SESSION max_execution_time = 7000" in sql
    ran = next(t for t, s in log["sql"] if "FROM big" in s)
    assert log["killed"] == [ran]  # the rest of the result is stopped on the server
    assert client.post(Q, json={"sessionId": "t", "connection": c, "sql": "update t set a = 1 where id = 2"}).status_code == 403
    rw = {**c, "readOnly": False}
    assert query(client, rw, "update t set a = 1 where id = 2", sid="w")["results"][0]["affected"] == 2
    assert query(client, rw, "select * from missing", sid="w")["error"]["message"] == "Table 'shop.missing' doesn't exist [1146]"
    assert [n["name"] for n in client.post("/api/studio/db/tree", json={"sessionId": "s", "connection": rw, "path": []}).json()["nodes"]] == ["shop", "mysql"]
    from studio.dbstudio.mysql_provider import tls_args
    assert tls_args({"tls": {"mode": "off"}}) == {"ssl_disabled": True}
    assert tls_args({"tls": {"mode": "verify", "caFile": "/ca.pem"}})["ssl_ca"] == "/ca.pem"


# ------------------------------------------------------------------------------------ MongoDB

def test_mongo_shell_syntax():
    pytest.importorskip("bson")
    from studio.dbstudio.mongo_provider import parse, split
    q = parse("db.users.find({age: {$gt: 30}, name: 'Ann',}, {name: 1}).sort({age: -1}).limit(5)")
    assert q == {"collection": "users", "op": "find", "args": [{"age": {"$gt": 30}, "name": "Ann"}, {"name": 1}], "chain": {"sort": {"age": -1}, "limit": 5}}
    q = parse('db.users.find({_id: ObjectId("65a1b2c3d4e5f60718293a4b"), at: ISODate("2024-01-02T00:00:00Z")})')
    assert str(q["args"][0]["_id"]) == "65a1b2c3d4e5f60718293a4b" and q["args"][0]["at"].year == 2024
    assert parse('db["my-coll"].countDocuments({})')["collection"] == "my-coll"
    assert parse('{"collection": "orders", "aggregate": [{"$match": {}}]}')["op"] == "aggregate"
    assert split("db.a.find({})\ndb.b.find({\n  x: 1\n})\n// note\ndb.c.drop()") == ["db.a.find({})", "db.b.find({\n  x: 1\n})", "db.c.drop()"]
    with pytest.raises(DbError, match="Write a query"):
        parse("SELECT 1")


class FakeCursor:
    def __init__(self, docs):
        self.docs, self.closed, self.lim = docs, False, None

    def sort(self, s):
        k, d = s[0]
        self.docs = sorted(self.docs, key=lambda x: x.get(k, 0), reverse=d < 0)
        return self

    def skip(self, n):
        self.docs = self.docs[n:]
        return self

    def limit(self, n):
        self.lim = n
        return self

    def __iter__(self):
        return iter(self.docs[: self.lim] if self.lim else self.docs)

    def close(self):
        self.closed = True


class FakeColl:
    def __init__(self, name, docs, log):
        self.name, self.docs, self.log = name, docs, log

    def find(self, flt, proj=None, **kw):
        self.log.append(("find", flt, kw))
        self.cur = FakeCursor([d for d in self.docs if all(d.get(k) == v for k, v in (flt or {}).items())])
        return self.cur

    def aggregate(self, pipeline, **kw):
        self.log.append(("aggregate", pipeline, kw))
        return FakeCursor([{"_id": "a", "n": 2}])

    def count_documents(self, flt, **kw):
        return len(self.docs)

    def delete_many(self, flt):
        self.log.append(("delete_many", flt))
        return types.SimpleNamespace(deleted_count=len(self.docs))


def test_mongo_provider(monkeypatch):
    pytest.importorskip("pymongo")
    from studio.dbstudio.mongo_provider import MongoProvider
    log = []
    docs = [{"_id": i, "name": f"u{i}", "age": 20 + i, **({"extra": True} if i == 3 else {})} for i in range(10)]

    class Client:
        def __init__(self, *a, **kw):
            log.append(("client", a, kw))

        def server_info(self):
            return {"version": "7.0.4"}

        def __getitem__(self, db):
            return _Db(db)

        def close(self):
            pass

    colls = {"users": FakeColl("users", docs, log)}

    class _Db:
        def __init__(self, name):
            self.name = name

        def __getitem__(self, c):
            return colls[c]

        def list_collection_names(self):
            return list(colls)

    import pymongo
    monkeypatch.setattr(pymongo, "MongoClient", Client)
    p = MongoProvider({"kind": "mongodb", "host": "m", "user": "app", "database": "shop", "authSource": "admin"}, {"password": "pw"})
    p.open()
    assert p.version() == "MongoDB 7.0.4"
    kw = log[0][2]
    assert kw["username"] == "app" and kw["password"] == "pw" and kw["authSource"] == "admin" and kw["directConnection"]
    r = p.run("db.users.find({}).sort({age: -1})", RunOpts(limit=4, timeout=3))
    assert r["rowCount"] == 4 and r["truncated"] and r["rows"][0][:3] == [9, "u9", 29]
    assert [c["name"] for c in r["columns"]] == ["_id", "name", "age"]
    assert colls["users"].cur.lim == 5 and colls["users"].cur.closed  # limit + 1 asked of the server, cursor closed
    assert ("find", {}, {"max_time_ms": 3000, "batch_size": 5}) in log
    assert p.run("db.users.find({_id: 3})", RunOpts())["columns"][-1]["name"] == "extra"
    assert p.is_read("db.users.aggregate([{$match: {}}])") and not p.is_read("db.users.aggregate([{$out: 'x'}])")
    assert not p.is_read("db.users.deleteMany({age: 3})") and p.needs_confirm("db.users.deleteMany({})")
    assert p.needs_confirm("db.users.drop()") and not p.needs_confirm("db.users.deleteMany({age: 3})")
    assert p.run("db.users.deleteMany({})", RunOpts())["affected"] == 10
    with pytest.raises(DbError, match="password"):
        MongoProvider({"kind": "mongodb", "uri": "mongodb://u:secret@h/db"}, {}).open()


# ------------------------------------------------------------------------------------ Redis

def fake_redis(store, log):
    mod = types.ModuleType("redis")
    exc = types.ModuleType("redis.exceptions")
    for n in ("RedisError", "AuthenticationError", "ConnectionError", "TimeoutError", "ResponseError"):
        setattr(exc, n, type(n, (Exception,), {}))
    mod.exceptions = exc

    class Pool:
        def disconnect(self):
            log.append("disconnect")

    class Redis:
        def __init__(self, **kw):
            log.append(("client", kw["db"], kw.get("password")))
            self.db, self.connection_pool = kw["db"], Pool()

        def info(self, section):
            return {"redis_version": "7.2.4"} if section == "server" else {"db0": {"keys": 3}, "db2": {"keys": 1}}

        def execute_command(self, *w):
            log.append(w)
            cmd = w[0].upper()
            if cmd == "GET":
                return store.get(w[1])
            if cmd == "SET":
                store[w[1]] = w[2].encode()
                return True
            if cmd == "HGETALL":
                return {b"name": b"Ann", b"bin": b"\xff\x00"}
            if cmd == "LRANGE":
                return [b"a", b"b"]
            if cmd == "SCAN":
                return [b"17", [b"user:1", b"user:2"]]
            raise exc.ResponseError(f"ERR unknown command '{w[0]}'")

        def scan_iter(self, match, count):
            return iter(sorted(store))

        def pipeline(self, transaction=False):
            class P:
                def __init__(self):
                    self.n = 0

                def type(self, k):
                    self.n += 1

                def execute(self):
                    return [b"string"] * self.n
            return P()

        def close(self):
            pass
    mod.Redis = Redis
    return mod, exc


def test_redis(monkeypatch):
    store, log = {"a": b"1", "user:1": b"x"}, []
    mod, exc = fake_redis(store, log)
    monkeypatch.setitem(sys.modules, "redis", mod)
    monkeypatch.setitem(sys.modules, "redis.exceptions", exc)
    from studio.dbstudio.redis_provider import RedisProvider
    p = RedisProvider({"kind": "redis", "host": "r", "database": "0", "readOnly": True}, {"password": "pw"})
    p.open()
    assert p.version() == "Redis 7.2.4" and log[0] == ("client", 0, "pw")
    assert p.statements("GET a\n\n# comment\nHGETALL h") == ["GET a", "HGETALL h"]
    assert p.run("GET a", RunOpts())["rows"] == [["1"]]
    h = p.run("HGETALL h", RunOpts())
    assert h["columns"][0]["name"] == "field" and h["rows"] == [["name", "Ann"], ["bin", "\\xff00"]]
    s = p.run('SCAN 0 MATCH "user:*"', RunOpts())
    assert s["rows"] == [[0, "user:1"], [1, "user:2"]] and "Next cursor: 17" in s["notice"]
    assert log[-1] == ("SCAN", "0", "MATCH", "user:*")
    assert p.is_read("CONFIG GET maxmemory") and not p.is_read("CONFIG SET maxmemory 1") and not p.is_read("SET a 2")
    assert p.needs_confirm("FLUSHDB") and p.needs_confirm("flushall") and not p.needs_confirm("DEL a")
    with pytest.raises(DbError, match="not supported"):
        p.run("BLPOP q 0", RunOpts())
    with pytest.raises(DbError, match="unknown command"):
        p.run("NOPE", RunOpts())
    assert [n["name"] for n in p.children([])] == ["db0", "db2"]
    assert [(n["name"], n["detail"]) for n in p.children(["db0"])] == [("a", "string"), ("user:1", "string")]
    p.cancel()
    assert "disconnect" in log


# ------------------------------------------------------------------------------------ lazy loading

def test_no_driver_is_imported_until_a_connection_opens():
    code = ("import sys; sys.path.insert(0, '.'); from studio import db_routes, addons_routes; from studio.dbstudio import available; "
            "available(); bad = [m for m in ('pg8000', 'pymysql', 'pymongo', 'bson', 'redis', 'duckdb', 'studio.dbstudio.sessions', "
            "'studio.dbstudio.postgres_provider') if m in sys.modules]; print(bad); sys.exit(1 if bad else 0)")
    import subprocess
    r = subprocess.run([sys.executable, "-c", code], cwd=os.path.dirname(os.path.dirname(__file__)), capture_output=True, text=True)
    assert r.returncode == 0, r.stdout + r.stderr


def test_providers_report(client):
    got = client.get("/api/studio/db/providers").json()["available"]
    assert got["sqlite"] is True and got["clickhouse"] is True
    assert got["duckdb"] in (True, "addon")
    assert available()["sqlite"] is True


# ------------------------------------------------------------------------------------ add-ons

def make_wheel(files):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        for name, data in files.items():
            z.writestr(name, data)
    return buf.getvalue()


@pytest.fixture
def mirror(monkeypatch, tmp_path):
    served = {}

    class H(BaseHTTPRequestHandler):
        def log_message(self, *a):
            pass

        def do_GET(self):
            data = served.get(self.path)
            if data is None:
                self.send_response(404)
                self.end_headers()
                return
            self.send_response(200)
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)
    srv = ThreadingHTTPServer(("127.0.0.1", 0), H)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    monkeypatch.setenv("DEVVY_ADDON_MIRROR", f"http://127.0.0.1:{srv.server_address[1]}")
    monkeypatch.setenv("DEVVY_DATA_DIR", str(tmp_path / "data"))

    def add(name, files, tamper=False):
        data = make_wheel(files)
        key = addons.platform_key()
        monkeypatch.setitem(addons.ADDONS, name, {
            "title": name, "version": "1.0", "module": name, "licence": "MIT", "purpose": "test",
            "wheels": {key: {"file": f"{name}-1.0-py3-none-any.whl", "url": "/p/", "size": len(data),
                             "sha256": hashlib.sha256(data + (b"x" if tamper else b"")).hexdigest()}}})
        served[f"/p/{name}-1.0-py3-none-any.whl"] = data
    yield add
    srv.shutdown()
    srv.server_close()


def test_addon_download_checksum_and_activation(client, mirror):
    mirror("devvy_fake_addon", {"devvy_fake_addon/__init__.py": "VALUE = 42\n"})
    with pytest.raises(addons.AddonMissing, match="downloaded the first time"):
        addons.require("devvy_fake_addon")
    st = client.get("/api/studio/addons/devvy_fake_addon").json()
    assert st["state"] == "not-installed" and st["size"] > 0
    client.post("/api/studio/addons/devvy_fake_addon/install")
    for _ in range(200):
        st = client.get("/api/studio/addons/devvy_fake_addon").json()
        if st["state"] in ("installed", "failed"):
            break
        time.sleep(0.02)
    assert st["state"] == "installed", st
    try:
        assert addons.require("devvy_fake_addon").VALUE == 42
        assert (addons.target("devvy_fake_addon") / ".ok").is_file()
    finally:
        client.delete("/api/studio/addons/devvy_fake_addon")
        sys.modules.pop("devvy_fake_addon", None)
    assert not addons.installed("devvy_fake_addon")
    assert client.get("/api/studio/addons/nope").status_code == 404


def test_addon_refuses_a_tampered_or_unsafe_download(mirror):
    mirror("devvy_bad_sum", {"devvy_bad_sum/__init__.py": ""}, tamper=True)
    with pytest.raises(RuntimeError, match="checksum"):
        addons.install("devvy_bad_sum")
    assert not addons.installed("devvy_bad_sum") and not list((addons.root() / ".download").iterdir())
    mirror("devvy_bad_path", {"../evil.py": "x"})
    with pytest.raises(ValueError, match="unsafe path"):
        addons.install("devvy_bad_path")
    assert not (addons.root() / "evil.py").exists() and not addons.installed("devvy_bad_path")


def test_addon_platforms():
    assert addons.platform_key("linux", "x86_64") == "linux-x86_64"
    assert addons.platform_key("darwin", "arm64") == "macos-arm64"
    assert addons.platform_key("win32", "AMD64") == "windows-amd64"
    for key in ("linux-x86_64", "linux-aarch64", "macos-arm64", "macos-x86_64", "windows-amd64", "windows-arm64"):
        w = addons.wheel_for("duckdb", key)
        assert w and len(w["sha256"]) == 64 and ("abi3" in w["file"] or "none-any" in w["file"]) and w["size"] < 40_000_000
