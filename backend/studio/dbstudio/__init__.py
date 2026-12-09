"""Database Studio's engine side: providers (one per kind of database), sessions and the keychain.

See db_routes.py for the routes and base.py for the provider interface.
"""
from __future__ import annotations

import importlib
import importlib.util
from typing import Any, Dict, Tuple

# kind -> (module, class, the Python package it needs: None for the standard library or httpx)
PROVIDERS: Dict[str, Tuple[str, str, str]] = {
    "sqlite": ("sqlite_provider", "SqliteProvider", ""),
    "duckdb": ("duckdb_provider", "DuckDbProvider", "addon:duckdb"),
    "postgres": ("postgres_provider", "PostgresProvider", "pg8000"),
    "mysql": ("mysql_provider", "MysqlProvider", "pymysql"),
    "clickhouse": ("clickhouse_provider", "ClickHouseProvider", "httpx"),
    "mongodb": ("mongo_provider", "MongoProvider", "pymongo"),
    "redis": ("redis_provider", "RedisProvider", "redis"),
}


def provider_class(kind: str):
    from .base import DbError
    spec = PROVIDERS.get(kind)
    if not spec:
        raise DbError(f"{kind or 'This kind of database'} is not supported. Choose one of: {', '.join(PROVIDERS)}.")
    mod = importlib.import_module(f"{__name__}.{spec[0]}")
    return getattr(mod, spec[1])


def available() -> Dict[str, Any]:
    """Which providers can run in this engine: True (driver installed), False, or "addon" (DuckDB:
    downloaded on first use). Looks the drivers up without importing them, so nothing loads early."""
    out: Dict[str, Any] = {}
    for kind, (_m, _c, pkg) in PROVIDERS.items():
        if not pkg:
            out[kind] = True
        elif pkg.startswith("addon:"):
            import addons
            name = pkg[6:]
            out[kind] = True if addons.installed(name) or addons.bundled(name) else ("addon" if addons.wheel_for(name) else False)
        else:
            try:
                out[kind] = importlib.util.find_spec(pkg) is not None
            except (ImportError, ValueError):
                out[kind] = False
    return out
