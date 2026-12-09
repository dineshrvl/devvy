"""MongoDB with pymongo (Apache-2.0; its dependency dnspython is ISC).

A query is written the way the mongo shell writes it, one per line or separated by semicolons:

    db.users.find({"age": {"$gt": 30}}, {"name": 1}).sort({"age": -1}).limit(50)
    db.orders.aggregate([{"$group": {"_id": "$status", "n": {"$sum": 1}}}])
    db.users.countDocuments({}) · db.users.distinct("country") · db.users.findOne({"_id": ObjectId("...")})
    db.users.insertOne({...}) · insertMany · updateOne · updateMany · deleteOne · deleteMany · db.users.drop()
    db.getCollectionNames() · db.stats()

or as JSON: {"collection": "users", "find": {...}, "projection": {...}, "sort": {...}, "skip": 0, "limit": 10}
and {"collection": "orders", "aggregate": [...]}.

Arguments are JSON, relaxed the way the shell allows: unquoted keys, 'single quotes', trailing commas,
ObjectId("..."), ISODate("..."), new Date("..."), NumberLong(1), NumberDecimal("1.5") (MongoDB Extended
JSON, as bson.json_util reads it, also works).

Read-only connections accept only find, findOne, aggregate (without $out or $merge), countDocuments,
estimatedDocumentCount, distinct and the listings. deleteMany({}), updateMany({}, ...) and drop() ask
for a confirmation. Results are read with a cursor capped at the row limit; maxTimeMS is the time limit.
"""
from __future__ import annotations

import json
import re
import time
from typing import Any, Dict, List, Optional

from .base import DbError, Provider, RunOpts, col, collect, jsonable, node, result, status_result
from . import sqltext

READ_OPS = {"find", "findone", "aggregate", "countdocuments", "count", "estimateddocumentcount", "distinct",
            "getcollectionnames", "stats", "getindexes", "listcollections"}
WRITE_OPS = {"insertone", "insertmany", "updateone", "updatemany", "deleteone", "deletemany", "replaceone", "drop",
             "createindex", "dropindex", "createcollection"}
CHAIN = {"sort", "limit", "skip", "projection", "hint", "maxtimems"}
_CALL = re.compile(r"^\s*db\s*(?:\.\s*([A-Za-z_$][\w$-]*)|\[\s*(['\"])(.+?)\2\s*\]|\.getCollection\(\s*(['\"])(.+?)\4\s*\))?\s*\.\s*([A-Za-z]+)\s*\(", re.S)


# ------------------------------------------------------------------------------------ relaxed JSON

def _to_json(text: str) -> str:
    """Shell-style object text -> strict Extended JSON text."""
    out, i, n = [], 0, len(text)
    while i < n:
        c = text[i]
        if c in "\"'":
            j, buf = i + 1, []
            while j < n and text[j] != c:
                if text[j] == "\\" and j + 1 < n:
                    buf.append(text[j:j + 2])
                    j += 2
                    continue
                buf.append('\\"' if text[j] == '"' else text[j])
                j += 1
            out.append('"' + "".join(buf).replace("\\'", "'") + '"')
            i = j + 1
            continue
        m = re.match(r"(?:new\s+)?(ObjectId|ISODate|Date|NumberLong|NumberInt|NumberDecimal|UUID)\s*\(\s*", text[i:])
        if m:
            j = i + m.end()
            k = j
            depth = 1
            while k < n and depth:
                depth += {"(": 1, ")": -1}.get(text[k], 0)
                k += 1
            arg = text[j:k - 1].strip().strip("'\"")
            kind = m.group(1)
            if kind == "ObjectId":
                out.append(json.dumps({"$oid": arg}))
            elif kind in ("ISODate", "Date"):
                out.append(json.dumps({"$date": arg}) if arg else json.dumps({"$date": {"$numberLong": str(int(time.time() * 1000))}}))
            elif kind == "NumberLong":
                out.append(json.dumps({"$numberLong": arg}))
            elif kind == "NumberInt":
                out.append(str(int(arg or 0)))
            elif kind == "NumberDecimal":
                out.append(json.dumps({"$numberDecimal": arg}))
            else:
                out.append(json.dumps({"$uuid": arg.replace("-", "")}))
            i = k
            continue
        m = re.match(r"[A-Za-z_$][\w$]*", text[i:])
        if m:
            word = m.group(0)
            rest = text[i + m.end():].lstrip()
            if rest.startswith(":") and word not in ("true", "false", "null"):
                out.append(json.dumps(word))
            else:
                out.append(word)
            i += m.end()
            continue
        if c == ",":
            rest = text[i + 1:].lstrip()
            if rest[:1] in ("}", "]"):
                i += 1
                continue
        out.append(c)
        i += 1
    return "".join(out)


def loads(text: str) -> Any:
    from bson import json_util
    try:
        return json_util.loads(_to_json(text))
    except Exception as e:
        raise DbError(f"Could not read {text[:120]!r} as JSON: {e}")


def _split_args(text: str) -> List[str]:
    """Top-level comma-separated arguments of a call."""
    args, depth, cur, q = [], 0, [], ""
    i = 0
    while i < len(text):
        c = text[i]
        if q:
            cur.append(c)
            if c == "\\" and i + 1 < len(text):
                cur.append(text[i + 1])
                i += 2
                continue
            if c == q:
                q = ""
        elif c in "\"'":
            q = c
            cur.append(c)
        elif c in "([{":
            depth += 1
            cur.append(c)
        elif c in ")]}":
            depth -= 1
            cur.append(c)
        elif c == "," and depth == 0:
            args.append("".join(cur).strip())
            cur = []
        else:
            cur.append(c)
        i += 1
    if "".join(cur).strip():
        args.append("".join(cur).strip())
    return args


def _call_end(text: str, start: int) -> int:
    """Index just past the ) that closes the call whose ( is at start - 1."""
    depth, i, q = 1, start, ""
    while i < len(text):
        c = text[i]
        if q:
            if c == "\\":
                i += 2
                continue
            if c == q:
                q = ""
        elif c in "\"'":
            q = c
        elif c in "([{":
            depth += 1
        elif c in ")]}":
            depth -= 1
            if depth == 0:
                return i + 1
        i += 1
    raise DbError("A bracket is not closed.")


def parse(stmt: str) -> Dict[str, Any]:
    """{collection, op, args: [...], chain: {sort, limit, skip, projection}}"""
    s = stmt.strip().rstrip(";")
    if s.startswith("{"):
        d = loads(s)
        if not isinstance(d, dict):
            raise DbError("A JSON query is an object such as {\"collection\": \"users\", \"find\": {}}.")
        coll = d.get("collection")
        for op in ("find", "aggregate", "countDocuments", "distinct"):
            if op in d:
                args = [d[op]] if op != "distinct" else [d[op], d.get("filter") or {}]
                if op == "find" and "projection" in d:
                    args.append(d["projection"])
                chain = {k: d[k] for k in ("sort", "skip", "limit") if k in d}
                return {"collection": coll, "op": op.lower(), "args": args, "chain": chain}
        raise DbError("A JSON query needs one of find, aggregate, countDocuments or distinct.")
    m = _CALL.match(s)
    if not m:
        raise DbError("Write a query such as db.users.find({}) or db.orders.aggregate([...]), one per line.")
    coll = m.group(1) or m.group(3) or m.group(5)
    op = m.group(6)
    end = _call_end(s, m.end())
    args = [loads(a) for a in _split_args(s[m.end():end - 1])]
    chain: Dict[str, Any] = {}
    rest = s[end:]
    while rest.strip():
        cm = re.match(r"\s*\.\s*([A-Za-z]+)\s*\(", rest)
        if not cm:
            raise DbError(f"Could not read {rest.strip()[:60]!r} after the call.")
        e2 = _call_end(rest, cm.end())
        name = cm.group(1).lower()
        if name not in CHAIN and name not in ("toarray", "pretty", "count"):
            raise DbError(f".{cm.group(1)}() is not supported here. Use sort, limit, skip or projection.")
        inner = _split_args(rest[cm.end():e2 - 1])
        if name in CHAIN:
            chain[name] = loads(inner[0]) if inner else None
        elif name == "count":
            chain["count"] = True
        rest = rest[e2:]
    if coll is None and op.lower() not in ("getcollectionnames", "stats", "listcollections"):
        raise DbError(f"db.{op}() is not supported here. Name a collection: db.<collection>.{op}(...).")
    return {"collection": coll, "op": op.lower(), "args": args, "chain": chain}


def split(text: str) -> List[str]:
    """Statements: separated by ; or by a new line that starts a new db. call."""
    out: List[str] = []
    for part in sqltext.split_statements(text):
        cur: List[str] = []
        for line in part.splitlines():
            if re.match(r"\s*(db\s*[.\[]|\{)", line) and cur and _balanced("\n".join(cur)):
                out.append("\n".join(cur).strip())
                cur = []
            if line.strip().startswith("//"):
                continue
            cur.append(line)
        if "\n".join(cur).strip():
            out.append("\n".join(cur).strip())
    return out


def _balanced(t: str) -> bool:
    depth, q = 0, ""
    i = 0
    while i < len(t):
        c = t[i]
        if q:
            if c == "\\":
                i += 2
                continue
            if c == q:
                q = ""
        elif c in "\"'":
            q = c
        elif c in "([{":
            depth += 1
        elif c in ")]}":
            depth -= 1
        i += 1
    return depth == 0 and not q


def _writes_out(pipeline: Any) -> bool:
    return isinstance(pipeline, list) and any(isinstance(st, dict) and ("$out" in st or "$merge" in st) for st in pipeline)


# ------------------------------------------------------------------------------------ provider

class MongoProvider(Provider):
    kind = "mongodb"
    label = "MongoDB"
    dialect = "json"
    default_port = 27017

    def open(self) -> None:
        import pymongo
        from pymongo.errors import PyMongoError
        tls = self.cfg.get("tls") or {}
        mode = tls.get("mode") or "off"
        kw: Dict[str, Any] = dict(serverSelectionTimeoutMS=int(float(self.cfg.get("connectTimeout") or 15) * 1000),
                                  connectTimeoutMS=15000, appname="Devvy Database Studio", tz_aware=False, uuidRepresentation="standard")
        user = str(self.cfg.get("user") or "").strip()
        if user:
            kw["username"] = user
            if self.secret.get("password"):
                kw["password"] = self.secret["password"]
            if self.cfg.get("authSource"):
                kw["authSource"] = self.cfg["authSource"]
        if mode != "off":
            kw["tls"] = True
            if mode == "require":
                kw["tlsAllowInvalidCertificates"] = True
                kw["tlsAllowInvalidHostnames"] = True
            if tls.get("caFile"):
                kw["tlsCAFile"] = tls["caFile"]
        uri = str(self.cfg.get("uri") or "").strip()
        host, port = self.address
        tunnelled = host != str(self.cfg.get("host") or "127.0.0.1").strip()
        try:
            if uri and not tunnelled:
                if re.search(r"://[^/@]*:[^/@]*@", uri):
                    raise DbError("Remove the password from the connection string and put it in the Password field: "
                                  "it is kept in the system keychain, not with the connection.")
                self.client = pymongo.MongoClient(uri, **kw)
            else:
                self.client = pymongo.MongoClient(host=host, port=int(port or 27017), directConnection=True, **kw)
            self.server_info = self.client.server_info()
        except DbError:
            raise
        except PyMongoError as e:
            self.close()
            raise DbError(f"Could not connect to MongoDB: {e}", 502)
        self.database = str(self.cfg.get("database") or "").strip() or (self.client.get_default_database(default="test").name if uri else "test")
        self._cursor = None

    def close(self) -> None:
        c = getattr(self, "client", None)
        if c is not None:
            try:
                c.close()
            except Exception:
                pass
            self.client = None

    def version(self) -> str:
        return f"MongoDB {self.server_info.get('version', '')}"

    def statements(self, text: str) -> List[str]:
        return split(text)

    def is_read(self, stmt: str) -> bool:
        try:
            q = parse(stmt)
        except DbError:
            return False
        if q["op"] == "aggregate":
            return not _writes_out(q["args"][0] if q["args"] else [])
        return q["op"] in READ_OPS

    def needs_confirm(self, stmt: str) -> Optional[str]:
        try:
            q = parse(stmt)
        except DbError:
            return None
        first = q["args"][0] if q["args"] else {}
        if q["op"] == "drop":
            return f"drop() removes the collection {q['collection']} and all its documents"
        if q["op"] in ("deletemany", "updatemany") and first in ({}, None):
            return f"{'deleteMany' if q['op'] == 'deletemany' else 'updateMany'} with an empty filter changes every document"
        return None

    def explain(self, stmt: str) -> str:
        raise DbError("Explain is available for SQL databases. For MongoDB, add .explain() in the mongo shell.")

    def _db(self, name: Optional[str] = None):
        return self.client[name or self.database]

    def run(self, stmt: str, opts: RunOpts) -> Dict[str, Any]:
        from pymongo.errors import AutoReconnect, ExecutionTimeout, PyMongoError
        t0 = time.monotonic()
        q = parse(stmt)
        db = self._db()
        op, args, chain = q["op"], q["args"], q["chain"]
        ms = int(opts.timeout * 1000)
        try:
            if op in ("getcollectionnames", "listcollections"):
                names = sorted(db.list_collection_names())
                return result([col("name", "string")], [[n] for n in names], statement=stmt, ms=(time.monotonic() - t0) * 1000)
            if op == "stats":
                return self._docs([db.command("dbstats")], stmt, opts, t0)
            coll = db[q["collection"]]
            if op in ("find", "findone"):
                flt = args[0] if args else {}
                proj = args[1] if len(args) > 1 else chain.get("projection")
                if chain.get("count"):
                    n = coll.count_documents(flt or {}, maxTimeMS=ms)
                    return result([col("count", "int")], [[n]], statement=stmt, ms=(time.monotonic() - t0) * 1000)
                limit = 1 if op == "findone" else int(chain.get("limit") or 0)
                cur = coll.find(flt or {}, proj, max_time_ms=ms, batch_size=min(opts.limit + 1, 1000))
                if chain.get("sort"):
                    cur = cur.sort(list(chain["sort"].items()) if isinstance(chain["sort"], dict) else chain["sort"])
                if chain.get("skip"):
                    cur = cur.skip(int(chain["skip"]))
                cap = opts.limit + 1 if not limit else min(limit, opts.limit + 1)
                cur = cur.limit(cap)
                return self._docs(cur, stmt, opts, t0, cursor=cur)
            if op == "aggregate":
                pipeline = args[0] if args else []
                if not isinstance(pipeline, list):
                    raise DbError("aggregate() takes a list of stages: db.orders.aggregate([{\"$match\": {...}}]).")
                cur = coll.aggregate(pipeline, maxTimeMS=ms, batchSize=min(opts.limit + 1, 1000))
                return self._docs(cur, stmt, opts, t0, cursor=cur)
            if op in ("countdocuments", "count"):
                n = coll.count_documents(args[0] if args else {}, maxTimeMS=ms)
                return result([col("count", "int")], [[n]], statement=stmt, ms=(time.monotonic() - t0) * 1000)
            if op == "estimateddocumentcount":
                return result([col("count", "int")], [[coll.estimated_document_count(maxTimeMS=ms)]], statement=stmt,
                              ms=(time.monotonic() - t0) * 1000)
            if op == "distinct":
                if not args or not isinstance(args[0], str):
                    raise DbError('distinct() takes a field name: db.users.distinct("country").')
                vals = coll.distinct(args[0], args[1] if len(args) > 1 else None, maxTimeMS=ms)
                rows, truncated, why = collect(([v] for v in vals), opts)
                return result([col(args[0])], rows, statement=stmt, ms=(time.monotonic() - t0) * 1000, truncated=truncated, why=why)
            if op == "getindexes":
                return self._docs(list(coll.list_indexes()), stmt, opts, t0)
            return self._write(coll, op, args, stmt, t0)
        except ExecutionTimeout:
            raise opts.stopped()
        except AutoReconnect as e:
            if opts.cancelled.is_set() or opts.timed_out.is_set():
                raise opts.stopped()
            raise DbError(f"The connection to MongoDB was lost: {e}", 502, lost=True)
        except PyMongoError as e:
            if opts.cancelled.is_set() or opts.timed_out.is_set():
                raise opts.stopped()
            raise DbError(str(e))
        finally:
            self._cursor = None

    def _write(self, coll, op: str, args: List[Any], stmt: str, t0: float) -> Dict[str, Any]:
        a = args + [None, None, None]
        done = lambda n, note="": status_result(stmt, (time.monotonic() - t0) * 1000, affected=n, notice=note)  # noqa: E731
        if op == "insertone":
            r = coll.insert_one(a[0])
            return done(1, f"Inserted _id {r.inserted_id}")
        if op == "insertmany":
            r = coll.insert_many(a[0] or [])
            return done(len(r.inserted_ids))
        if op in ("updateone", "updatemany", "replaceone"):
            fn = {"updateone": coll.update_one, "updatemany": coll.update_many, "replaceone": coll.replace_one}[op]
            r = fn(a[0] or {}, a[1] or {}, **(a[2] or {}))
            return done(r.modified_count, f"Matched {r.matched_count}.")
        if op in ("deleteone", "deletemany"):
            r = (coll.delete_one if op == "deleteone" else coll.delete_many)(a[0] or {})
            return done(r.deleted_count)
        if op == "drop":
            coll.drop()
            return done(None, f"Dropped {coll.name}.")
        if op == "createindex":
            spec = a[0] or {}
            name = coll.create_index(list(spec.items()) if isinstance(spec, dict) else spec, **(a[1] or {}))
            return done(None, f"Created index {name}.")
        if op == "dropindex":
            coll.drop_index(a[0])
            return done(None, "Dropped the index.")
        if op == "createcollection":
            coll.database.create_collection(coll.name)
            return done(None)
        raise DbError(f".{op}() is not supported here.")

    def _docs(self, docs, stmt: str, opts: RunOpts, t0: float, cursor=None) -> Dict[str, Any]:
        self._cursor = cursor
        rows, truncated, why = collect(([d] for d in docs), opts, convert=lambda d: d)
        if cursor is not None:
            try:
                cursor.close()
            except Exception:
                pass
        keys: List[str] = []
        seen = set()
        for (d,) in rows:
            for k in (d.keys() if isinstance(d, dict) else ["value"]):
                if k not in seen:
                    seen.add(k)
                    keys.append(k)
        if "_id" in seen:
            keys.remove("_id")
            keys.insert(0, "_id")
        types: Dict[str, str] = {}
        table = []
        for (d,) in rows:
            d = d if isinstance(d, dict) else {"value": d}
            row = []
            for k in keys:
                v = d.get(k)
                if k not in types and v is not None:
                    types[k] = type(v).__name__
                row.append(jsonable(v))
            table.append(row)
        return result([col(k, types.get(k, "")) for k in keys], table, statement=stmt, ms=(time.monotonic() - t0) * 1000,
                      truncated=truncated, why=why)

    def cancel(self) -> None:
        cur = self._cursor
        if cur is not None:
            try:
                cur.close()
            except Exception:
                pass

    def children(self, path: List[str]) -> List[Dict[str, Any]]:
        from pymongo.errors import PyMongoError
        try:
            if not path:
                try:
                    names = self.client.list_database_names()
                except PyMongoError:
                    names = [self.database]  # a user allowed one database only
                return [node(n, "database", detail="default" if n == self.database else "") for n in sorted(names)]
            db = self._db(path[0])
            if len(path) == 1:
                out = []
                for c in sorted(db.list_collections(), key=lambda c: c["name"]):
                    out.append(node(c["name"], "view" if c.get("type") == "view" else "collection"))
                return out
            fields: Dict[str, set] = {}
            for d in db[path[1]].find({}, limit=100, max_time_ms=10_000):
                for k, v in d.items():
                    fields.setdefault(k, set()).add(type(v).__name__)
            order = sorted(fields, key=lambda k: (k != "_id", k))
            return [node(k, "column", detail=" | ".join(sorted(fields[k])), leaf=True, pk=k == "_id") for k in order]
        except PyMongoError as e:
            raise DbError(str(e))
