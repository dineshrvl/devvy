"""Redis with redis-py (MIT): a key browser in the schema tree and a command box, one command a line.

    GET user:1 · HGETALL session:abc · LRANGE queue 0 20 · SCAN 0 MATCH user:* COUNT 100 · INFO memory

Read-only connections accept only commands that read (READ_COMMANDS). FLUSHDB, FLUSHALL, SWAPDB,
SHUTDOWN and DEBUG ask for a confirmation. Blocking and streaming commands (BLPOP, SUBSCRIBE,
MONITOR...) are refused: they would hold the connection. At the time limit the connection is closed.
"""
from __future__ import annotations

import shlex
import time
from typing import Any, Dict, List, Optional

from .base import DbError, Provider, RunOpts, col, collect, node, result, status_result

READ_COMMANDS = {
    "get", "mget", "strlen", "getrange", "exists", "type", "ttl", "pttl", "expiretime", "keys", "scan", "randomkey", "dbsize",
    "hget", "hgetall", "hkeys", "hvals", "hlen", "hmget", "hscan", "hexists", "hstrlen", "hrandfield",
    "lrange", "llen", "lindex", "lpos", "smembers", "scard", "sismember", "smismember", "sscan", "srandmember", "sinter", "sunion", "sdiff",
    "zrange", "zrangebyscore", "zrevrange", "zrevrangebyscore", "zrangebylex", "zcard", "zscore", "zmscore", "zrank", "zrevrank",
    "zscan", "zcount", "zlexcount", "xrange", "xrevrange", "xlen", "xinfo", "info", "ping", "echo", "time", "lastsave", "role",
    "memory", "object", "dump", "select", "bitcount", "getbit", "bitpos", "pfcount", "geopos", "geodist", "geosearch", "geohash",
    "json.get", "json.type", "json.strlen", "json.arrlen", "json.objkeys", "command", "client", "config", "slowlog", "touch",
}
# Subcommands of these that change things.
WRITE_SUB = {"config": {"set", "rewrite", "resetstat"}, "client": {"kill", "pause", "setname", "no-evict", "reply"},
             "slowlog": {"reset"}, "memory": {"purge"}, "xinfo": set(), "object": set(), "command": set()}
CONFIRM = {"flushdb": "FLUSHDB deletes every key in this database", "flushall": "FLUSHALL deletes every key in every database",
           "swapdb": "SWAPDB swaps two whole databases", "shutdown": "SHUTDOWN stops the Redis server",
           "debug": "DEBUG can crash or block the server"}
REFUSED = {"blpop", "brpop", "brpoplpush", "blmove", "bzpopmin", "bzpopmax", "blmpop", "bzmpop", "subscribe", "psubscribe",
           "ssubscribe", "monitor", "sync", "psync", "wait", "waitaof", "multi", "exec", "watch", "quit", "reset"}
TREE_KEYS = 1000


def words(stmt: str) -> List[str]:
    try:
        return shlex.split(stmt, posix=True)
    except ValueError as e:
        raise DbError(f"Could not read the command: {e}")


def text(v: Any) -> Any:
    if isinstance(v, (bytes, bytearray)):
        try:
            return bytes(v).decode("utf-8")
        except UnicodeDecodeError:
            return "\\x" + bytes(v)[:4096].hex()
    return v


class RedisProvider(Provider):
    kind = "redis"
    label = "Redis"
    dialect = "redis"
    default_port = 6379

    def _client(self, db: int):
        import redis
        tls = self.cfg.get("tls") or {}
        mode = tls.get("mode") or "off"
        host, port = self.address
        kw: Dict[str, Any] = dict(host=host, port=int(port or 6379), db=db, username=str(self.cfg.get("user") or "").strip() or None,
                                  password=self.secret.get("password") or None, socket_connect_timeout=float(self.cfg.get("connectTimeout") or 15),
                                  socket_timeout=None, client_name="devvy-database-studio", decode_responses=False)
        if mode != "off":
            kw["ssl"] = True
            kw["ssl_cert_reqs"] = "none" if mode == "require" else "required"
            kw["ssl_check_hostname"] = mode == "verify"
            if tls.get("caFile"):
                kw["ssl_ca_certs"] = tls["caFile"]
        return redis.Redis(**kw)

    def open(self) -> None:
        import redis
        try:
            self.db = int(self.cfg.get("database") or 0)
        except ValueError:
            raise DbError("The Redis database is a number, 0 to 15 on most servers.")
        self.client = self._client(self.db)
        self._others: Dict[int, Any] = {}
        try:
            self.info = self.client.info("server")
        except redis.exceptions.AuthenticationError as e:
            self.close()
            raise DbError(f"Redis refused the login: {e}")
        except redis.exceptions.RedisError as e:
            self.close()
            raise DbError(f"Could not connect to Redis at {self.cfg.get('host')}:{self.cfg.get('port') or 6379}: {e}", 502)

    def close(self) -> None:
        for c in [getattr(self, "client", None), *getattr(self, "_others", {}).values()]:
            if c is not None:
                try:
                    c.close()
                except Exception:
                    pass
        self.client = None
        self._others = {}

    def version(self) -> str:
        return f"Redis {self.info.get('redis_version', '')}"

    def statements(self, text_: str) -> List[str]:
        return [ln.strip() for ln in text_.splitlines() if ln.strip() and not ln.strip().startswith(("#", "//"))]

    def is_read(self, stmt: str) -> bool:
        w = [x.lower() for x in words(stmt)]
        if not w:
            return True
        cmd = w[0]
        if cmd not in READ_COMMANDS:
            return False
        sub = WRITE_SUB.get(cmd)
        if sub and len(w) > 1 and w[1] in sub:
            return False
        if cmd == "config" and (len(w) < 2 or w[1] != "get"):
            return False
        return True

    def needs_confirm(self, stmt: str) -> Optional[str]:
        w = words(stmt)
        return CONFIRM.get(w[0].lower()) if w else None

    def explain(self, stmt: str) -> str:
        raise DbError("Explain is available for SQL databases.")

    def run(self, stmt: str, opts: RunOpts) -> Dict[str, Any]:
        import redis
        t0 = time.monotonic()
        w = words(stmt)
        if not w:
            return status_result(stmt, 0)
        cmd = w[0].lower()
        if cmd in REFUSED:
            raise DbError(f"{w[0].upper()} waits or streams and is not supported in the command box.")
        if cmd == "select":
            try:
                self.db = int(w[1])
            except (IndexError, ValueError):
                raise DbError("SELECT takes a database number, such as SELECT 1.")
        try:
            resp = self.client.execute_command(*w)
        except redis.exceptions.TimeoutError:
            self.client.connection_pool.disconnect()
            raise opts.stopped()
        except redis.exceptions.ConnectionError as e:
            if opts.cancelled.is_set() or opts.timed_out.is_set():
                raise opts.stopped()
            raise DbError(f"The connection to Redis was lost: {e}", 502, lost=True)
        except redis.exceptions.ResponseError as e:
            raise DbError(str(e))
        except redis.exceptions.RedisError as e:
            raise DbError(str(e))
        ms = (time.monotonic() - t0) * 1000
        return self.shape(resp, stmt, opts, ms)

    def shape(self, resp: Any, stmt: str, opts: RunOpts, ms: float) -> Dict[str, Any]:
        """A reply as a table: a hash as field/value, a list as index/value, a scan as cursor and keys."""
        if isinstance(resp, dict):
            rows, truncated, why = collect(([text(k), _cell(v)] for k, v in resp.items()), opts)
            return result([col("field"), col("value")], rows, statement=stmt, ms=ms, truncated=truncated, why=why)
        if isinstance(resp, (list, tuple, set)):
            items = list(resp)
            if len(items) == 2 and isinstance(items[1], list) and words(stmt)[0].lower().endswith("scan"):
                rows, truncated, why = collect(([i, _cell(v)] for i, v in enumerate(items[1])), opts)
                return result([col("#"), col("value")], rows, statement=stmt, ms=ms, truncated=truncated, why=why,
                              notice=f"Next cursor: {text(items[0])} (0 means the scan is complete).")
            rows, truncated, why = collect(([i, _cell(v)] for i, v in enumerate(items)), opts)
            return result([col("#"), col("value")], rows, statement=stmt, ms=ms, truncated=truncated, why=why)
        if resp is True or resp == b"OK":
            return status_result(stmt, ms, notice="OK")
        return result([col("value")], [[_cell(resp)]], statement=stmt, ms=ms)

    def cancel(self) -> None:
        c = getattr(self, "client", None)
        if c is not None:
            try:
                c.connection_pool.disconnect()
            except Exception:
                pass

    def _for_db(self, db: int):
        if db == self.db:
            return self.client
        if db not in self._others:
            self._others[db] = self._client(db)
        return self._others[db]

    def children(self, path: List[str]) -> List[Dict[str, Any]]:
        import redis
        try:
            if not path:
                ks = self.client.info("keyspace") or {}
                dbs = {self.db: 0}
                for name, v in ks.items():
                    if str(name).startswith("db"):
                        dbs[int(str(name)[2:])] = int(v.get("keys", 0)) if isinstance(v, dict) else 0
                return [node(f"db{n}", "database", detail=f"{k:,} keys") for n, k in sorted(dbs.items())]
            c = self._for_db(int(path[0][2:]) if path[0].startswith("db") else int(path[0]))
            if len(path) == 1:
                pattern = str(self.cfg.get("keyPattern") or "*")
                keys = []
                for k in c.scan_iter(match=pattern, count=500):
                    keys.append(k)
                    if len(keys) >= TREE_KEYS:
                        break
                keys.sort()
                pipe = c.pipeline(transaction=False)
                for k in keys:
                    pipe.type(k)
                types = pipe.execute() if keys else []
                out = [node(text(k), "key", detail=text(t), leaf=True) for k, t in zip(keys, types)]
                if len(keys) >= TREE_KEYS:
                    out.append(node(f"First {TREE_KEYS:,} keys shown. Use SCAN in a query for the rest.", "note", leaf=True))
                return out
            return []
        except redis.exceptions.RedisError as e:
            raise DbError(str(e))


def _cell(v: Any) -> Any:
    v = text(v)
    if isinstance(v, (list, tuple)):
        return [_cell(x) for x in v]
    if isinstance(v, dict):
        return {str(text(k)): _cell(x) for k, x in v.items()}
    return v
