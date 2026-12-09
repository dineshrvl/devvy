"""PostgreSQL with pg8000 (pure Python, BSD-3-Clause; its one dependency, scramp, is MIT-0).

pg8000 was chosen over psycopg 3: psycopg is LGPL-3.0 and its binary wheel bundles libpq and OpenSSL
(several MB per platform), while pg8000 is a few hundred KB of Python that runs everywhere the engine
does. What psycopg's server-side cursors would give, streaming, is done here with DECLARE ... CURSOR
and FETCH, so a large SELECT never arrives in memory as a whole.

- Read-only connections: SET SESSION CHARACTERISTICS AS TRANSACTION READ ONLY, so the server refuses
  writes as well as the engine's own statement check.
- Time limit: statement_timeout on the server.
- Cancel: pg_cancel_backend(<pid>) from a second, short-lived connection.
"""
from __future__ import annotations

import ssl
import time
from typing import Any, Dict, List, Optional

from . import sqltext
from .base import DbError, RunOpts, col, collect, node, result
from .dbapi import DbApiProvider

STREAMABLE = {"select", "with", "values", "table"}
BATCH = 500
OIDS = {16: "bool", 17: "bytea", 18: "char", 19: "name", 20: "int8", 21: "int2", 23: "int4", 25: "text", 26: "oid",
        114: "json", 142: "xml", 700: "float4", 701: "float8", 790: "money", 1042: "bpchar", 1043: "varchar",
        1082: "date", 1083: "time", 1114: "timestamp", 1184: "timestamptz", 1186: "interval", 1266: "timetz",
        1700: "numeric", 2950: "uuid", 3802: "jsonb", 869: "inet", 650: "cidr", 1009: "text[]", 1007: "int4[]",
        1016: "int8[]", 1015: "varchar[]"}


def ssl_context(cfg: Dict[str, Any]) -> Optional[ssl.SSLContext]:
    """TLS for a connection: off, require (encrypted, certificate not checked) or verify (checked)."""
    tls = cfg.get("tls") or {}
    mode = tls.get("mode") or "off"
    if mode == "off":
        return None
    ctx = ssl.create_default_context(cafile=tls.get("caFile") or None)
    if mode == "require":
        ctx.check_hostname = False
        ctx.verify_mode = ssl.CERT_NONE
    return ctx


def sock_timeout(conn, seconds: float) -> None:
    """pg8000 keeps the connect timeout on the socket for every read; set it for what comes next."""
    s = getattr(conn, "_usock", None)
    if s is not None:
        try:
            s.settimeout(seconds)
        except OSError:
            pass


def pg_message(e: Exception) -> str:
    """The server's message, detail and hint (pg8000 gives them as a dict of PostgreSQL fields)."""
    a = e.args[0] if e.args else ""
    if isinstance(a, dict):
        parts = [a.get("M", "")]
        if a.get("D"):
            parts.append(f"Detail: {a['D']}")
        if a.get("H"):
            parts.append(f"Hint: {a['H']}")
        if a.get("P"):
            parts.append(f"(at character {a['P']})")
        code = a.get("C")
        return " ".join(p for p in parts if p) + (f" [{code}]" if code else "")
    return str(e)


class PostgresProvider(DbApiProvider):
    kind = "postgres"
    label = "PostgreSQL"
    default_port = 5432
    type_name = staticmethod(lambda code: OIDS.get(code, str(code) if code is not None else ""))

    def _connect(self, database: Optional[str] = None):
        import pg8000.dbapi
        host, port = self.address
        try:
            c = pg8000.dbapi.connect(
                user=str(self.cfg.get("user") or "postgres"), host=host, port=int(port or 5432),
                database=(database or str(self.cfg.get("database") or "").strip() or None),
                password=self.secret.get("password") or None, ssl_context=ssl_context(self.cfg),
                timeout=float(self.cfg.get("connectTimeout") or 15), application_name="Devvy Database Studio")
        except pg8000.dbapi.DatabaseError as e:
            raise DbError(pg_message(e))
        except pg8000.dbapi.InterfaceError as e:
            raise DbError(f"Could not connect to PostgreSQL at {self.cfg.get('host')}:{self.cfg.get('port') or 5432}: {e}", 502)
        except OSError as e:
            raise DbError(f"Could not connect to PostgreSQL at {self.cfg.get('host')}:{self.cfg.get('port') or 5432}: {e}", 502)
        c.autocommit = True
        if self.cfg.get("readOnly"):
            cur = c.cursor()
            cur.execute("SET SESSION CHARACTERISTICS AS TRANSACTION READ ONLY")
            cur.close()
        return c

    def open(self) -> None:
        self.conn = self._connect()
        self._others: Dict[str, Any] = {}
        cur = self.conn.cursor()
        cur.execute("SELECT pg_backend_pid(), current_database()")
        self.pid, self.database = cur.fetchone()
        cur.close()

    def close(self) -> None:
        for c in list(getattr(self, "_others", {}).values()):
            try:
                c.close()
            except Exception:
                pass
        self._others = {}
        super().close()

    def _q(self, sql: str, args: tuple = (), conn=None) -> List[tuple]:
        import pg8000.dbapi
        conn = conn or self.conn
        sock_timeout(conn, 60)
        cur = conn.cursor()
        try:
            cur.execute(sql, args) if args else cur.execute(sql)
            return list(cur.fetchall()) if cur.description else []
        except (pg8000.dbapi.InterfaceError, OSError) as e:
            raise DbError(f"The connection to PostgreSQL was lost: {e}", 502, lost=True)
        except Exception as e:
            raise DbError(pg_message(e))
        finally:
            cur.close()

    def version(self) -> str:
        return self._q("SELECT version()")[0][0]

    def run(self, stmt: str, opts: RunOpts) -> Dict[str, Any]:
        import pg8000.dbapi
        t0 = time.monotonic()
        sock_timeout(self.conn, opts.timeout + 15)
        cur = self.conn.cursor()
        try:
            cur.execute(f"SET statement_timeout = {int(opts.timeout * 1000)}")
            if sqltext.main_keyword(stmt) in STREAMABLE and sqltext.is_read(stmt):
                return self._stream(cur, stmt, opts, t0)
            cur.execute(stmt)
            return self.run_cursor(cur, stmt, opts, t0)
        except pg8000.dbapi.DatabaseError as e:
            a = e.args[0] if e.args else {}
            if isinstance(a, dict) and a.get("C") == "57014":  # query_canceled (statement_timeout or cancel)
                raise opts.stopped()
            raise DbError(pg_message(e))
        except (pg8000.dbapi.InterfaceError, OSError) as e:
            if opts.cancelled.is_set() or opts.timed_out.is_set():
                raise opts.stopped()
            raise DbError(f"The connection to PostgreSQL was lost: {e}", 502, lost=True)
        finally:
            try:
                cur.close()
            except Exception:
                pass

    def _stream(self, cur, stmt: str, opts: RunOpts, t0: float) -> Dict[str, Any]:
        """A SELECT through a server-side cursor: FETCH a batch at a time up to the row limit."""
        cur.execute("BEGIN")
        try:
            cur.execute(f"DECLARE devvy_rows NO SCROLL CURSOR FOR {stmt}")
            cur.execute(f"FETCH FORWARD {BATCH} FROM devvy_rows")
            cols = [col(d[0], self.type_name(d[1])) for d in cur.description or []]
            first = list(cur.fetchall())

            def rows():
                batch = first
                while batch:
                    yield from batch
                    if len(batch) < BATCH:
                        return
                    cur.execute(f"FETCH FORWARD {BATCH} FROM devvy_rows")
                    batch = list(cur.fetchall())

            got, truncated, why = collect(rows(), opts)
            cur.execute("CLOSE devvy_rows")
            cur.execute("COMMIT")
        except Exception:
            try:
                cur.execute("ROLLBACK")
            except Exception:
                pass
            raise
        return result(cols, got, statement=stmt, ms=(time.monotonic() - t0) * 1000, truncated=truncated, why=why)

    def cancel(self) -> None:
        pid = getattr(self, "pid", None)
        if not pid:
            return
        try:
            c = self._connect(self.database)
            try:
                cur = c.cursor()
                cur.execute("SELECT pg_cancel_backend(%s)", (pid,))
            finally:
                c.close()
        except Exception:
            pass

    def _conn_for(self, db: str):
        if db == self.database:
            return self.conn
        if db not in self._others:
            self._others[db] = self._connect(db)
        return self._others[db]

    def children(self, path: List[str]) -> List[Dict[str, Any]]:
        if not path:
            rows = self._q("SELECT datname FROM pg_database WHERE NOT datistemplate AND datallowconn ORDER BY datname")
            return [node(r[0], "database", detail="connected" if r[0] == self.database else "") for r in rows]
        conn = self._conn_for(path[0])
        if len(path) == 1:
            rows = self._q("SELECT nspname FROM pg_namespace WHERE nspname NOT LIKE 'pg\\_%' AND nspname <> 'information_schema' "
                           "ORDER BY nspname = 'public' DESC, nspname", (), conn)
            return [node(r[0], "schema") for r in rows]
        if len(path) == 2:
            rows = self._q("SELECT c.relname, c.relkind FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace "
                           "WHERE n.nspname = %s AND c.relkind IN ('r','v','m','p','f') ORDER BY c.relname", (path[1],), conn)
            kinds = {"v": "view", "m": "view"}
            return [node(n, kinds.get(k, "table"), detail={"m": "materialized", "f": "foreign", "p": "partitioned"}.get(k, ""))
                    for n, k in rows]
        schema, table = path[1], path[2]
        rows = self._q(
            "SELECT a.attname, format_type(a.atttypid, a.atttypmod), a.attnotnull, "
            "COALESCE((SELECT true FROM pg_index i WHERE i.indrelid = c.oid AND i.indisprimary AND a.attnum = ANY(i.indkey)), false), "
            "(SELECT cf.relname || '.' || af.attname FROM pg_constraint k JOIN pg_class cf ON cf.oid = k.confrelid "
            " JOIN pg_attribute af ON af.attrelid = k.confrelid AND af.attnum = k.confkey[array_position(k.conkey, a.attnum)] "
            " WHERE k.conrelid = c.oid AND k.contype = 'f' AND a.attnum = ANY(k.conkey) LIMIT 1) "
            "FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid JOIN pg_namespace n ON n.oid = c.relnamespace "
            "WHERE n.nspname = %s AND c.relname = %s AND a.attnum > 0 AND NOT a.attisdropped ORDER BY a.attnum",
            (schema, table), conn)
        return [node(n, "column", detail=t, leaf=True, notNull=bool(nn), pk=bool(pk), fk=fk or "") for n, t, nn, pk, fk in rows]
