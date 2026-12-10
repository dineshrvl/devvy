"""The company server's database: one SQLite file on the server's volume (<data>/company.db).

Users, sessions and bearer tokens (digests only), pending sign-ins, device sign-ins, each user's
saved app data (the same items as studio/store_routes.py, per user), secret values (encrypted,
crypto.py) and the audit log. Back it up with `sqlite3 company.db ".backup backup.db"` (safe while
the server runs) together with DEVVY_COMPANY_SECRET_KEY, without which the secrets cannot be read.

Schema changes are numbered migrations (MIGRATIONS) applied in order at start; PRAGMA user_version
records how far a file has come. Never edit a released migration: add the next one.
"""
from __future__ import annotations

import json
import sqlite3
import threading
import time
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional

MIGRATIONS: List[str] = [
    # 1: the first schema
    """
    CREATE TABLE users (
        id TEXT PRIMARY KEY, subject TEXT NOT NULL UNIQUE, email TEXT NOT NULL DEFAULT '', name TEXT NOT NULL DEFAULT '',
        groups TEXT NOT NULL DEFAULT '[]', created REAL NOT NULL, seen REAL NOT NULL);
    CREATE TABLE sessions (
        digest TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, kind TEXT NOT NULL,
        csrf TEXT NOT NULL DEFAULT '', created REAL NOT NULL, login_at REAL NOT NULL, expires REAL NOT NULL, client TEXT NOT NULL DEFAULT '');
    CREATE INDEX sessions_by_user ON sessions(user_id);
    CREATE TABLE logins (
        state TEXT PRIMARY KEY, verifier TEXT NOT NULL, nonce TEXT NOT NULL, return_to TEXT NOT NULL, expires REAL NOT NULL);
    CREATE TABLE devices (
        digest TEXT PRIMARY KEY, user_code TEXT NOT NULL UNIQUE, client TEXT NOT NULL, status TEXT NOT NULL,
        user_id TEXT, expires REAL NOT NULL, polled REAL NOT NULL DEFAULT 0);
    CREATE TABLE app_store (
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, ns TEXT NOT NULL, key TEXT NOT NULL,
        value TEXT, updated REAL NOT NULL, deleted INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (user_id, ns, key));
    CREATE INDEX app_store_by_time ON app_store(user_id, updated);
    CREATE TABLE secrets (
        scope TEXT NOT NULL, owner TEXT NOT NULL, name TEXT NOT NULL, blob TEXT NOT NULL, updated REAL NOT NULL,
        PRIMARY KEY (scope, owner, name));
    CREATE TABLE audit (
        id INTEGER PRIMARY KEY AUTOINCREMENT, ts REAL NOT NULL, user_id TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT '',
        action TEXT NOT NULL, target TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT '', duration_ms INTEGER, ip TEXT NOT NULL DEFAULT '');
    CREATE INDEX audit_by_time ON audit(ts);
    """,
]


class Database:
    def __init__(self, path: Path):
        self.path = Path(path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        try:
            self.path.parent.chmod(0o700)
        except OSError:
            pass
        self._lock = threading.RLock()
        self._con = sqlite3.connect(str(self.path), timeout=15, check_same_thread=False, isolation_level=None)
        self._con.execute("PRAGMA journal_mode=WAL")
        self._con.execute("PRAGMA foreign_keys=ON")
        self._con.execute("PRAGMA secure_delete=ON")
        try:
            self.path.chmod(0o600)
        except OSError:
            pass
        self.migrate()

    def migrate(self) -> int:
        with self._lock:
            have = self._con.execute("PRAGMA user_version").fetchone()[0]
            for n, sql in enumerate(MIGRATIONS[have:], start=have + 1):
                try:
                    # One transaction per migration: a failed one leaves the file as it was.
                    self._con.executescript(f"BEGIN;\n{sql}\n;PRAGMA user_version={n};\nCOMMIT;")
                except Exception:
                    if self._con.in_transaction:
                        self._con.execute("ROLLBACK")
                    raise
            return self._con.execute("PRAGMA user_version").fetchone()[0]

    def tx(self, fn: Callable[[sqlite3.Connection], Any]) -> Any:
        with self._lock:
            self._con.execute("BEGIN IMMEDIATE")
            try:
                out = fn(self._con)
                self._con.execute("COMMIT")
                return out
            except Exception:
                self._con.execute("ROLLBACK")
                raise

    def one(self, sql: str, args: tuple = ()) -> Optional[tuple]:
        with self._lock:
            return self._con.execute(sql, args).fetchone()

    def all(self, sql: str, args: tuple = ()) -> List[tuple]:
        with self._lock:
            return self._con.execute(sql, args).fetchall()

    def run(self, sql: str, args: tuple = ()) -> int:
        with self._lock:
            return self._con.execute(sql, args).rowcount

    def close(self) -> None:
        with self._lock:
            self._con.close()

    # ------------------------------------------------------------------ users

    def upsert_user(self, subject: str, email: str, name: str, groups: List[str]) -> str:
        import secrets as pysecrets
        now = time.time()

        def go(con):
            row = con.execute("SELECT id FROM users WHERE subject=?", (subject,)).fetchone()
            if row:
                con.execute("UPDATE users SET email=?, name=?, groups=?, seen=? WHERE id=?", (email, name, json.dumps(groups), now, row[0]))
                return row[0]
            uid = "u_" + pysecrets.token_hex(12)
            con.execute("INSERT INTO users (id, subject, email, name, groups, created, seen) VALUES (?,?,?,?,?,?,?)",
                        (uid, subject, email, name, json.dumps(groups), now, now))
            return uid
        return self.tx(go)

    def user(self, uid: str) -> Optional[Dict[str, Any]]:
        r = self.one("SELECT id, subject, email, name, groups FROM users WHERE id=?", (uid,))
        return {"id": r[0], "subject": r[1], "email": r[2], "name": r[3], "groups": json.loads(r[4])} if r else None

    # ------------------------------------------------------------------ housekeeping

    def prune(self, audit_days: int) -> None:
        now = time.time()
        self.run("DELETE FROM sessions WHERE expires < ?", (now,))
        self.run("DELETE FROM logins WHERE expires < ?", (now,))
        self.run("DELETE FROM devices WHERE expires < ?", (now - 3600,))
        self.run("DELETE FROM audit WHERE ts < ?", (now - audit_days * 86400,))

    def audit(self, action: str, user: Optional[Dict[str, Any]] = None, target: str = "", status: str = "",
              duration_ms: Optional[int] = None, ip: str = "") -> None:
        """Who did what, when. Never a payload, an input or a secret value: names and outcomes only."""
        self.run("INSERT INTO audit (ts, user_id, email, action, target, status, duration_ms, ip) VALUES (?,?,?,?,?,?,?,?)",
                 (time.time(), (user or {}).get("id", ""), (user or {}).get("email", ""), action, target[:200], status[:40], duration_ms, ip[:64]))
