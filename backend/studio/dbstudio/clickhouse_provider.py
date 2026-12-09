"""ClickHouse over its HTTP interface (httpx, already in the engine: no driver to install).

Each statement is one POST. Rows come back as JSONCompactEachRowWithNamesAndTypes, read line by
line as they arrive and dropped at the row limit (the response is closed, which stops the query).

- Read-only connections send readonly=2: the server refuses writes but still accepts the settings
  sent with each query (max_execution_time).
- Time limit: max_execution_time on the server, and the engine's watchdog.
- Cancel: KILL QUERY for the query's id, and the response is closed.
- TLS: https with the certificate checked (verify), or not checked (require), and a CA file.
- Through an SSH tunnel the request goes to the tunnel's local end with the server's name kept for
  TLS (SNI) and the Host header.
"""
from __future__ import annotations

import json
import time
import uuid
from typing import Any, Dict, List, Optional

from .base import DbError, Provider, RunOpts, col, collect, node, result, status_result

FORMAT = "JSONCompactEachRowWithNamesAndTypes"


class ClickHouseProvider(Provider):
    kind = "clickhouse"
    label = "ClickHouse"
    default_port = 8123

    def open(self) -> None:
        import httpx
        tls = self.cfg.get("tls") or {}
        mode = tls.get("mode") or "off"
        self.https = mode != "off"
        verify: Any = True
        if mode == "require":
            verify = False
        elif mode == "verify" and tls.get("caFile"):
            import ssl
            verify = ssl.create_default_context(cafile=tls["caFile"])
        self.server_host = str(self.cfg.get("host") or "127.0.0.1").strip()
        host, port = self.address
        port = int(port or (8443 if self.https else 8123))
        h = f"[{host}]" if ":" in host else host
        self.base = f"{'https' if self.https else 'http'}://{h}:{port}/"
        self.headers = {"X-ClickHouse-User": str(self.cfg.get("user") or "default")}
        if self.secret.get("password"):
            self.headers["X-ClickHouse-Key"] = self.secret["password"]
        if host != self.server_host:  # through a tunnel
            self.headers["Host"] = f"{self.server_host}:{self.cfg.get('port') or port}"
        self.client = httpx.Client(verify=verify, timeout=httpx.Timeout(float(self.cfg.get("connectTimeout") or 15), read=None),
                                   trust_env=False)
        self._running: Optional[str] = None
        self._response = None
        self.database = str(self.cfg.get("database") or "").strip()

    def close(self) -> None:
        c = getattr(self, "client", None)
        if c is not None:
            try:
                c.close()
            except Exception:
                pass
            self.client = None

    def _ext(self) -> Dict[str, Any]:
        return {"sni_hostname": self.server_host} if self.https and self.address[0] != self.server_host else {}

    def _params(self, opts: Optional[RunOpts] = None, **extra: Any) -> Dict[str, Any]:
        p: Dict[str, Any] = {"default_format": FORMAT, "output_format_json_quote_64bit_integers": 1}
        if self.database:
            p["database"] = self.database
        if opts is not None:
            p["max_execution_time"] = int(max(1, opts.timeout))
        if self.cfg.get("readOnly"):
            p["readonly"] = 2
        p.update(extra)
        return p

    def _error(self, status: int, text: str) -> DbError:
        msg = text.strip() or f"ClickHouse answered {status}."
        if status in (401, 403) or "Authentication failed" in msg:
            return DbError(f"ClickHouse refused the login: {msg}")
        return DbError(msg)

    def _simple(self, sql: str, **params: Any) -> List[List[Any]]:
        """A small query whose whole answer is read (schema, version)."""
        import httpx
        try:
            r = self.client.post(self.base, params=self._params(**params), content=sql.encode(), headers=self.headers,
                                 extensions=self._ext())
        except httpx.HTTPError as e:
            raise DbError(f"Could not reach ClickHouse at {self.base}: {e}", 502, lost=True)
        if r.status_code != 200:
            raise self._error(r.status_code, r.text)
        lines = [ln for ln in r.text.splitlines() if ln.strip()]
        return [json.loads(ln) for ln in lines[2:]]

    def version(self) -> str:
        return f"ClickHouse {self._simple('SELECT version()')[0][0]}"

    def run(self, stmt: str, opts: RunOpts) -> Dict[str, Any]:
        import httpx
        t0 = time.monotonic()
        qid = f"devvy-{uuid.uuid4()}"
        self._running = qid
        try:
            with self.client.stream("POST", self.base, params=self._params(opts, query_id=qid), content=stmt.encode(),
                                    headers=self.headers, extensions=self._ext()) as r:
                self._response = r
                if r.status_code != 200:
                    raise self._error(r.status_code, r.read().decode("utf-8", "replace"))
                summary = {}
                try:
                    summary = json.loads(r.headers.get("x-clickhouse-summary") or "{}")
                except ValueError:
                    pass
                lines = r.iter_lines()
                head = []
                for ln in lines:
                    if ln.strip():
                        head.append(ln)
                    if len(head) == 2:
                        break
                if not head:
                    written = int(summary.get("written_rows") or 0)
                    return status_result(stmt, (time.monotonic() - t0) * 1000, affected=written or None)
                try:
                    names, types = json.loads(head[0]), json.loads(head[1])
                    if not isinstance(names, list) or not isinstance(types, list):
                        raise ValueError
                except ValueError:
                    # The statement chose its own output FORMAT: show it as text.
                    text = "\n".join(head) + "\n" + "\n".join(list(_take(lines, 5000)))
                    return result([col("output", "String")], [[ln] for ln in text.splitlines()], statement=stmt,
                                  ms=(time.monotonic() - t0) * 1000, kind="text")
                cols = [col(n, t) for n, t in zip(names, types)]

                def rows():
                    for ln in lines:
                        if not ln.strip():
                            continue
                        try:
                            yield json.loads(ln)
                        except ValueError:
                            # An error in the middle of the stream is sent as text.
                            raise DbError(ln.strip())

                got, truncated, why = collect(rows(), opts)
                return result(cols, got, statement=stmt, ms=(time.monotonic() - t0) * 1000, truncated=truncated, why=why)
        except httpx.HTTPError as e:
            if opts.cancelled.is_set() or opts.timed_out.is_set():
                raise opts.stopped()
            raise DbError(f"Could not reach ClickHouse at {self.base}: {e}", 502, lost=isinstance(e, httpx.TransportError))
        except DbError as e:
            if "TIMEOUT_EXCEEDED" in str(e) or "QUERY_WAS_CANCELLED" in str(e):
                raise opts.stopped()
            raise
        finally:
            self._running = None
            self._response = None

    def cancel(self) -> None:
        qid, resp = self._running, self._response
        if qid:
            try:
                self._simple("KILL QUERY WHERE query_id = {qid:String} ASYNC", param_qid=qid)
            except Exception:
                pass
        if resp is not None:
            try:
                resp.close()
            except Exception:
                pass

    def children(self, path: List[str]) -> List[Dict[str, Any]]:
        if not path:
            return [node(r[0], "database") for r in self._simple("SELECT name FROM system.databases ORDER BY name")]
        if len(path) == 1:
            rows = self._simple("SELECT name, engine FROM system.tables WHERE database = {db:String} ORDER BY name", param_db=path[0])
            return [node(n, "view" if "View" in (e or "") else "table", detail=e or "") for n, e in rows]
        rows = self._simple("SELECT name, type, is_in_primary_key, is_in_sorting_key FROM system.columns "
                            "WHERE database = {db:String} AND table = {t:String} ORDER BY position", param_db=path[0], param_t=path[1])
        return [node(n, "column", detail=t, leaf=True, pk=bool(pk), sortKey=bool(sk), notNull=not t.startswith("Nullable"))
                for n, t, pk, sk in rows]


def _take(it, n: int):
    for i, x in enumerate(it):
        if i >= n:
            return
        yield x
