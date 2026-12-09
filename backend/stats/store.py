"""SQLite storage for usage stats: daily aggregates only, never a row per visit.

Tables
    counts(day, site, dim, key, n)       daily counters. dim is one of:
                                         pageviews (key ''), page (path), ref (referrer host),
                                         screen, country, event (name), prop ("event|key=value"),
                                         visitors (key '', daily unique visitors)
    visitors(day, site, h)               today's visitor hashes, only to count each visitor once.
                                         Rows from earlier days are deleted (with their salt).
    salts(day, salt)                     today's random salt for the visitor hash
    ext(day, source, metric, key, value) numbers collected from outside: GitHub, VS Code
                                         Marketplace, Open VSX (see collector.py)
    meta(k, v)                           collector state (last run, last error)
    usage(day, product, dim, key, n)     opt-in usage counts from the apps (usage.py), daily totals:
                                         tool (tool id), os (family), version (app version),
                                         batches (key '', batches received)

The file lives on the backend's data volume: $DEVVY_STATS_DB, else $DEVVY_DATA_DIR/stats.db.
"""
from __future__ import annotations

import hashlib
import os
import secrets
import sqlite3
import threading
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Dict, Iterable, List, Optional, Tuple

# Distinct keys kept per day, site and dimension; anything past it is counted as "(other)",
# so a flood of made-up paths cannot grow the database without bound.
KEY_CAP = {"page": 1000, "ref": 500, "event": 50, "prop": 2000, "country": 300, "screen": 5}
USAGE_CAP = {"tool": 2000, "version": 100, "os": 5, "batches": 1}
OTHER = "(other)"

SCHEMA = """
CREATE TABLE IF NOT EXISTS counts (day TEXT, site TEXT, dim TEXT, key TEXT, n INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (day, site, dim, key)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS visitors (day TEXT, site TEXT, h TEXT, PRIMARY KEY (day, site, h)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS salts (day TEXT PRIMARY KEY, salt TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS ext (day TEXT, source TEXT, metric TEXT, key TEXT, value REAL,
    PRIMARY KEY (day, source, metric, key)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT);
CREATE TABLE IF NOT EXISTS usage (day TEXT, product TEXT, dim TEXT, key TEXT, n INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (day, product, dim, key)) WITHOUT ROWID;
"""


def default_path() -> Path:
    if os.environ.get("DEVVY_STATS_DB"):
        return Path(os.environ["DEVVY_STATS_DB"])
    base = os.environ.get("DEVVY_DATA_DIR") or str(Path(__file__).resolve().parent.parent)
    return Path(base) / "stats.db"


def today() -> str:
    return datetime.now(timezone.utc).date().isoformat()


class Store:
    def __init__(self, path: Optional[os.PathLike] = None):
        self.path = Path(path) if path else default_path()
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.lock = threading.Lock()
        self.db = sqlite3.connect(str(self.path), check_same_thread=False, isolation_level=None)
        self.db.execute("PRAGMA journal_mode=WAL")
        self.db.execute("PRAGMA synchronous=NORMAL")
        self.db.executescript(SCHEMA)
        self._salt_day: Optional[str] = None
        self._salt = ""

    def close(self):
        self.db.close()

    # ---- visits ----

    def _salt_for(self, day: str) -> str:
        if self._salt_day == day:
            return self._salt
        row = self.db.execute("SELECT salt FROM salts WHERE day=?", (day,)).fetchone()
        if row:
            salt = row[0]
        else:
            salt = secrets.token_hex(16)
            self.db.execute("INSERT OR IGNORE INTO salts(day, salt) VALUES (?, ?)", (day, salt))
            salt = self.db.execute("SELECT salt FROM salts WHERE day=?", (day,)).fetchone()[0]
        # Yesterday's salt and hashes are deleted as soon as the day changes: after that no one,
        # including us, can link a hash back to an address.
        self.db.execute("DELETE FROM salts WHERE day < ?", (day,))
        self.db.execute("DELETE FROM visitors WHERE day < ?", (day,))
        self._salt_day, self._salt = day, salt
        return salt

    def visitor_hash(self, ip: str, ua: str, day: Optional[str] = None) -> str:
        day = day or today()
        with self.lock:
            salt = self._salt_for(day)
        return hashlib.sha256(f"{salt}|{ip}|{ua}".encode("utf-8", "replace")).hexdigest()[:32]

    def _bump(self, day: str, site: str, dim: str, key: str, n: int = 1):
        cap = KEY_CAP.get(dim)
        if cap is not None and key != OTHER:
            exists = self.db.execute("SELECT 1 FROM counts WHERE day=? AND site=? AND dim=? AND key=?", (day, site, dim, key)).fetchone()
            if not exists:
                used = self.db.execute("SELECT COUNT(*) FROM counts WHERE day=? AND site=? AND dim=?", (day, site, dim)).fetchone()[0]
                if used >= cap:
                    key = OTHER
        self.db.execute(
            "INSERT INTO counts(day, site, dim, key, n) VALUES (?,?,?,?,?) "
            "ON CONFLICT(day, site, dim, key) DO UPDATE SET n = n + excluded.n", (day, site, dim, key, n))

    def record(self, hit: Dict, ip: str, ua: str, day: Optional[str] = None) -> None:
        """Count one cleaned hit (see track.clean). ip and ua are only hashed, never stored."""
        day = day or today()
        site = hit["site"]
        with self.lock:
            salt = self._salt_for(day)
            h = hashlib.sha256(f"{salt}|{ip}|{ua}".encode("utf-8", "replace")).hexdigest()[:32]
            self.db.execute("BEGIN")
            try:
                new = self.db.execute("INSERT OR IGNORE INTO visitors(day, site, h) VALUES (?,?,?)", (day, site, h)).rowcount
                if new:
                    self._bump(day, site, "visitors", "")
                event = hit.get("event")
                if event:
                    self._bump(day, site, "event", event)
                    for k, v in sorted((hit.get("props") or {}).items()):
                        self._bump(day, site, "prop", f"{event}|{k}={v}")
                else:
                    self._bump(day, site, "pageviews", "")
                    self._bump(day, site, "page", hit["path"])
                    if hit.get("ref"):
                        self._bump(day, site, "ref", hit["ref"])
                    if hit.get("screen"):
                        self._bump(day, site, "screen", hit["screen"])
                    if hit.get("country"):
                        self._bump(day, site, "country", hit["country"])
                self.db.execute("COMMIT")
            except Exception:
                self.db.execute("ROLLBACK")
                raise

    # ---- opt-in usage counts from the apps ----

    def _bump_usage(self, day: str, product: str, dim: str, key: str, n: int):
        cap = USAGE_CAP.get(dim)
        if cap is not None and key != OTHER:
            exists = self.db.execute("SELECT 1 FROM usage WHERE day=? AND product=? AND dim=? AND key=?", (day, product, dim, key)).fetchone()
            if not exists:
                used = self.db.execute("SELECT COUNT(*) FROM usage WHERE day=? AND product=? AND dim=?", (day, product, dim)).fetchone()[0]
                if used >= cap:
                    key = OTHER
        self.db.execute(
            "INSERT INTO usage(day, product, dim, key, n) VALUES (?,?,?,?,?) "
            "ON CONFLICT(day, product, dim, key) DO UPDATE SET n = n + excluded.n", (day, product, dim, key, n))

    def record_usage(self, batch: Dict) -> None:
        """Add one cleaned batch (usage.clean) to the daily totals. Nothing else is kept."""
        product = batch["product"]
        with self.lock:
            self.db.execute("BEGIN")
            try:
                for day in sorted({d for d, _, _ in batch["rows"]}):
                    self._bump_usage(day, product, "batches", "", 1)
                    self._bump_usage(day, product, "os", batch["os"], 1)
                    self._bump_usage(day, product, "version", batch["version"], 1)
                for day, tool, n in batch["rows"]:
                    self._bump_usage(day, product, "tool", tool, n)
                self.db.execute("COMMIT")
            except Exception:
                self.db.execute("ROLLBACK")
                raise

    def usage(self, start: str, end: str) -> List[Tuple[str, str, str, str, int]]:
        with self.lock:
            return self.db.execute(
                "SELECT day, product, dim, key, n FROM usage WHERE day BETWEEN ? AND ? ORDER BY day, product, dim, key",
                (start, end)).fetchall()

    # ---- outside numbers ----

    def put_ext(self, rows: Iterable[Tuple[str, str, str, str, float]]) -> int:
        rows = list(rows)
        with self.lock:
            self.db.execute("BEGIN")
            self.db.executemany(
                "INSERT INTO ext(day, source, metric, key, value) VALUES (?,?,?,?,?) "
                "ON CONFLICT(day, source, metric, key) DO UPDATE SET value = excluded.value", rows)
            self.db.execute("COMMIT")
        return len(rows)

    def get_meta(self, k: str) -> Optional[str]:
        with self.lock:
            row = self.db.execute("SELECT v FROM meta WHERE k=?", (k,)).fetchone()
        return row[0] if row else None

    def set_meta(self, k: str, v: Optional[str]) -> None:
        with self.lock:
            self.db.execute("INSERT INTO meta(k, v) VALUES (?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v", (k, v))

    # ---- reading ----

    def counts(self, start: str, end: str) -> List[Tuple[str, str, str, str, int]]:
        with self.lock:
            return self.db.execute(
                "SELECT day, site, dim, key, n FROM counts WHERE day BETWEEN ? AND ? ORDER BY day, site, dim, key",
                (start, end)).fetchall()

    def ext(self, start: str, end: str) -> List[Tuple[str, str, str, str, float]]:
        with self.lock:
            return self.db.execute(
                "SELECT day, source, metric, key, value FROM ext WHERE day BETWEEN ? AND ? ORDER BY day, source, metric, key",
                (start, end)).fetchall()

    def ext_latest(self, source: str, metric: str, on_or_before: str) -> Tuple[Optional[str], Dict[str, float]]:
        """The newest day's values of one metric (snapshot metrics such as referrers or release downloads)."""
        with self.lock:
            row = self.db.execute("SELECT MAX(day) FROM ext WHERE source=? AND metric=? AND day <= ?",
                                  (source, metric, on_or_before)).fetchone()
            if not row or not row[0]:
                return None, {}
            vals = self.db.execute("SELECT key, value FROM ext WHERE source=? AND metric=? AND day=?",
                                   (source, metric, row[0])).fetchall()
        return row[0], {k: v for k, v in vals}


_store: Optional[Store] = None
_store_lock = threading.Lock()


def get_store() -> Store:
    global _store
    with _store_lock:
        if _store is None:
            _store = Store()
        return _store


def set_store(store: Optional[Store]) -> None:
    """For tests: use this store (or None to open the default one again)."""
    global _store
    with _store_lock:
        _store = store


def parse_day(s: Optional[str], fallback: date) -> date:
    if not s:
        return fallback
    return date.fromisoformat(s[:10])
