"""MySQL and MariaDB with PyMySQL (pure Python, MIT).

- Rows are read with an unbuffered cursor (SSCursor), so a large result streams. When the row limit is
  reached, the rest of the query is stopped with KILL QUERY from a second connection.
- Read-only connections: SET SESSION TRANSACTION READ ONLY (the server refuses writes) besides the
  engine's statement check.
- Time limit: max_execution_time (MySQL, SELECT only) or max_statement_time (MariaDB), and the engine's
  watchdog, which kills the query.
"""
from __future__ import annotations

import time
from typing import Any, Dict, List

from .base import DbError, RunOpts, node
from .dbapi import DbApiProvider

TYPES = {0: "decimal", 1: "tinyint", 2: "smallint", 3: "int", 4: "float", 5: "double", 6: "null", 7: "timestamp", 8: "bigint",
         9: "mediumint", 10: "date", 11: "time", 12: "datetime", 13: "year", 15: "varchar", 16: "bit", 245: "json",
         246: "decimal", 247: "enum", 248: "set", 249: "tinyblob", 250: "mediumblob", 251: "longblob", 252: "blob",
         253: "varchar", 254: "char", 255: "geometry"}


def tls_args(cfg: Dict[str, Any]) -> Dict[str, Any]:
    tls = cfg.get("tls") or {}
    mode = tls.get("mode") or "off"
    if mode == "off":
        return {"ssl_disabled": True}
    if mode == "require":
        return {"ssl": {"check_hostname": False}, "ssl_verify_cert": False, "ssl_verify_identity": False}
    out: Dict[str, Any] = {"ssl_verify_cert": True, "ssl_verify_identity": True}
    if tls.get("caFile"):
        out["ssl_ca"] = tls["caFile"]
    else:
        out["ssl"] = {}  # the system's certificate store
    return out


def my_message(e: Exception) -> str:
    a = getattr(e, "args", ())
    if len(a) >= 2 and isinstance(a[0], int):
        return f"{a[1]} [{a[0]}]"
    return str(e)


class MysqlProvider(DbApiProvider):
    kind = "mysql"
    label = "MySQL"
    dialect = "mysql"
    hash_comments = True
    default_port = 3306
    type_name = staticmethod(lambda code: TYPES.get(code, str(code) if code is not None else ""))

    def _connect(self):
        import pymysql
        host, port = self.address
        try:
            return pymysql.connect(
                host=host, port=int(port or 3306), user=str(self.cfg.get("user") or "root"),
                password=self.secret.get("password") or "", database=str(self.cfg.get("database") or "").strip() or None,
                charset="utf8mb4", autocommit=True, connect_timeout=float(self.cfg.get("connectTimeout") or 15),
                program_name="Devvy Database Studio", **tls_args(self.cfg))
        except pymysql.err.OperationalError as e:
            code = e.args[0] if e.args else 0
            if code in (2003, 2005, 2006, 2013):
                raise DbError(f"Could not connect to MySQL at {self.cfg.get('host')}:{self.cfg.get('port') or 3306}: {my_message(e)}", 502)
            raise DbError(my_message(e))
        except pymysql.err.MySQLError as e:
            raise DbError(my_message(e))
        except OSError as e:
            raise DbError(f"Could not connect to MySQL at {self.cfg.get('host')}:{self.cfg.get('port') or 3306}: {e}", 502)

    def open(self) -> None:
        self.conn = self._connect()
        self.mariadb = "mariadb" in self.conn.get_server_info().lower()
        self.label = "MariaDB" if self.mariadb else "MySQL"
        if self.cfg.get("readOnly"):
            with self.conn.cursor() as cur:
                cur.execute("SET SESSION TRANSACTION READ ONLY")

    def version(self) -> str:
        return f"{self.label} {self.conn.get_server_info()}"

    def _limit_time(self, cur, seconds: float) -> None:
        try:
            if self.mariadb:
                cur.execute(f"SET SESSION max_statement_time = {seconds:.3f}")
            else:
                cur.execute(f"SET SESSION max_execution_time = {int(seconds * 1000)}")
        except Exception:
            pass

    def run(self, stmt: str, opts: RunOpts) -> Dict[str, Any]:
        import pymysql
        if self.conn is None or not self.conn.open:
            self.open()
        t0 = time.monotonic()
        with self.conn.cursor() as c:
            self._limit_time(c, opts.timeout)
        cur = self.conn.cursor(pymysql.cursors.SSCursor)
        try:
            cur.execute(stmt)
            res = self.run_cursor(cur, stmt, opts, t0)
            if res["truncated"]:
                self._stop_rest(cur)
                cur = None
            return res
        except pymysql.err.MySQLError as e:
            code = e.args[0] if e.args else 0
            if opts.cancelled.is_set() or opts.timed_out.is_set() or code in (1317, 3024, 1969):
                self._drop_if_broken()
                raise opts.stopped()
            if code in (2006, 2013):
                self._drop_if_broken()
                raise DbError(f"The connection to the server was lost: {my_message(e)}", 502, lost=True)
            raise DbError(my_message(e))
        finally:
            if cur is not None:
                try:
                    cur.close()
                except Exception:
                    self._drop_if_broken()

    def _stop_rest(self, cur) -> None:
        """Enough rows were read: stop the query on the server rather than reading what is left."""
        self.cancel()
        try:
            cur.close()
        except Exception:
            self._drop_if_broken(force=True)

    def _drop_if_broken(self, force: bool = False) -> None:
        if force or (self.conn is not None and not self.conn.open):
            try:
                self.conn._force_close()  # the next statement reconnects
            except Exception:
                pass
            self.conn = None

    def cancel(self) -> None:
        conn = self.conn
        if conn is None:
            return
        try:
            tid = conn.thread_id()
            side = self._connect()
            try:
                with side.cursor() as c:
                    c.execute(f"KILL QUERY {int(tid)}")
            finally:
                side.close()
        except Exception:
            pass

    def _q(self, sql: str, args: tuple = ()) -> List[tuple]:
        import pymysql
        if self.conn is None or not self.conn.open:
            self.open()
        try:
            with self.conn.cursor() as c:
                c.execute(sql, args or None)
                return list(c.fetchall())
        except pymysql.err.MySQLError as e:
            if e.args and e.args[0] in (2006, 2013):
                self._drop_if_broken(force=True)
                raise DbError(f"The connection to the server was lost: {my_message(e)}", 502, lost=True)
            raise DbError(my_message(e))

    def children(self, path: List[str]) -> List[Dict[str, Any]]:
        if not path:
            return [node(r[0], "database") for r in self._q("SHOW DATABASES")]
        if len(path) == 1:
            rows = self._q("SELECT table_name, table_type FROM information_schema.tables WHERE table_schema = %s ORDER BY table_name", (path[0],))
            return [node(n, "view" if "VIEW" in (t or "") else "table") for n, t in rows]
        rows = self._q("SELECT column_name, column_type, is_nullable, column_key FROM information_schema.columns "
                       "WHERE table_schema = %s AND table_name = %s ORDER BY ordinal_position", (path[0], path[1]))
        fks = {r[0]: f"{r[1]}.{r[2]}" for r in self._q(
            "SELECT column_name, referenced_table_name, referenced_column_name FROM information_schema.key_column_usage "
            "WHERE table_schema = %s AND table_name = %s AND referenced_table_name IS NOT NULL", (path[0], path[1]))}
        return [node(n, "column", detail=t, leaf=True, notNull=nl == "NO", pk=k == "PRI", fk=fks.get(n, "")) for n, t, nl, k in rows]
