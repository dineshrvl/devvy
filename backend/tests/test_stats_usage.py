"""Opt-in anonymous usage counts from the apps: POST /api/usage (stats/usage.py)."""
import importlib
import json
from datetime import date, timedelta

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from public_guard import PublicGuard
from stats import usage
from stats.store import Store, set_store, today

stats_router_mod = importlib.import_module("stats.router")
TOKEN = "s3cret-stats-token-for-tests"
TODAY = today()
YESTERDAY = (date.fromisoformat(TODAY) - timedelta(days=1)).isoformat()


@pytest.fixture
def store(tmp_path, monkeypatch):
    monkeypatch.setenv("DEVVY_STATS_TOKEN", TOKEN)
    monkeypatch.setenv("DEVVY_TRUST_PROXY", "1")
    s = Store(tmp_path / "stats.db")
    set_store(s)
    stats_router_mod.usage_limiter.hits.clear()
    yield s
    set_store(None)
    s.close()


def client():
    app = FastAPI()
    app.include_router(stats_router_mod.router, prefix="/api")
    app.add_middleware(PublicGuard, allow=["pdf"], max_upload_mb=1, uploads_per_hour=2, trust_proxy=True)
    return TestClient(app)


def batch(**over):
    b = {"v": 1, "product": "vscode", "version": "2.3.1", "os": "windows",
         "counts": {YESTERDAY: {"json-formatter": 3, "pdf-merge": 1}}}
    b.update(over)
    return b


def send(c, body, ip="203.0.113.5"):
    raw = body if isinstance(body, (bytes, str)) else json.dumps(body)
    # Sent as text/plain by the apps (no CORS preflight), and without a browser User-Agent (the extension).
    return c.post("/api/usage", content=raw, headers={"content-type": "text/plain", "x-forwarded-for": ip, "user-agent": "node"})


def rows(store):
    return {(d, p, dim, k): n for d, p, dim, k, n in store.usage("2000-01-01", "2999-01-01")}


def test_stores_daily_totals_only(store):
    c = client()
    assert send(c, batch()).status_code == 204
    assert send(c, batch(product="desktop", os="macos", version="2.3.0", counts={YESTERDAY: {"json-formatter": 2}}), ip="198.51.100.9").status_code == 204
    got = rows(store)
    assert got[(YESTERDAY, "vscode", "tool", "json-formatter")] == 3
    assert got[(YESTERDAY, "vscode", "tool", "pdf-merge")] == 1
    assert got[(YESTERDAY, "desktop", "tool", "json-formatter")] == 2
    assert got[(YESTERDAY, "vscode", "batches", "")] == 1
    assert got[(YESTERDAY, "vscode", "os", "windows")] == 1
    assert got[(YESTERDAY, "desktop", "version", "2.3.0")] == 1
    # Aggregates add up; nothing about the sender is kept.
    send(c, batch(counts={YESTERDAY: {"json-formatter": 4}}), ip="192.0.2.1")
    assert rows(store)[(YESTERDAY, "vscode", "tool", "json-formatter")] == 7
    dump = "\n".join(store.db.iterdump())
    for secret in ("203.0.113.5", "198.51.100.9", "192.0.2.1", "node"):
        assert secret not in dump


@pytest.mark.parametrize("bad", [
    {"extra": 1},                                                     # unknown key
    {"v": 2},
    {"product": "chrome"},
    {"os": "Windows 11"},
    {"version": "latest"},
    {"version": "1.2.3; rm -rf"},
    {"counts": {}},
    {"counts": []},
    {"counts": {YESTERDAY: {}}},
    {"counts": {YESTERDAY: {"C:/Users/asha/report.pdf": 1}}},       # a path is not a tool id
    {"counts": {YESTERDAY: {"Json-Formatter": 1}}},
    {"counts": {YESTERDAY: {"x": 1}}},                              # too short
    {"counts": {YESTERDAY: {"a" * 49: 1}}},                         # too long
    {"counts": {YESTERDAY: {"json-formatter": 0}}},
    {"counts": {YESTERDAY: {"json-formatter": -1}}},
    {"counts": {YESTERDAY: {"json-formatter": 10_001}}},
    {"counts": {YESTERDAY: {"json-formatter": 1.5}}},
    {"counts": {YESTERDAY: {"json-formatter": True}}},
    {"counts": {YESTERDAY: {"json-formatter": "3"}}},
    {"counts": {"2020-01-01": {"json-formatter": 1}}},               # too old
    {"counts": {"2999-01-01": {"json-formatter": 1}}},               # in the future
    {"counts": {"12/08/2026": {"json-formatter": 1}}},
    {"counts": {f"{YESTERDAY}T00:00": {"json-formatter": 1}}},
    {"counts": {YESTERDAY: {f"tool-{i}": 1 for i in range(151)}}},  # too many tools
])
def test_strict_validation(store, bad):
    c = client()
    assert send(c, batch(**bad)).status_code == 400
    assert rows(store) == {}


def test_not_json_or_not_an_object(store):
    c = client()
    for body in (b"", b"nope", b"[]", b"null", b'"x"', "\u00ff".encode("latin-1")):
        assert send(c, body).status_code == 400
    assert rows(store) == {}


def test_body_limit(store):
    c = client()
    big = batch(counts={YESTERDAY: {f"tool-{i:04d}-{'x' * 30}": 1 for i in range(120)}})
    assert send(c, big).status_code == 413
    assert rows(store) == {}


def test_rate_limit(store, monkeypatch):
    monkeypatch.setattr(stats_router_mod, "usage_limiter", stats_router_mod._Limiter(2, 60))
    c = client()
    codes = [send(c, batch()).status_code for _ in range(4)]
    assert codes == [204, 204, 429, 429]
    assert rows(store)[(YESTERDAY, "vscode", "tool", "json-formatter")] == 6
    assert send(c, batch(), ip="198.51.100.20").status_code == 204  # another address


def test_clean_accepts_today_and_a_few_days_back():
    t = date.fromisoformat(TODAY)
    days = {(t - timedelta(days=i)).isoformat(): {"json-formatter": 1} for i in range(3)}
    b = usage.clean(batch(counts=days), TODAY)
    assert b is not None and len(b["rows"]) == 3
    assert usage.clean(batch(counts={(t - timedelta(days=4)).isoformat(): {"json-formatter": 1}}), TODAY) is None
    assert usage.clean(batch(version="2.3.1-beta.2"), TODAY) is not None


def test_dashboard_shows_tools_by_product(store):
    c = client()
    send(c, batch())
    send(c, batch(product="web", os="linux", counts={YESTERDAY: {"json-formatter": 5}}), ip="198.51.100.1")
    r = c.get("/api/stats", headers={"authorization": f"Bearer {TOKEN}"})
    u = r.json()["usage"]
    assert u["totals"] == {"vscode": 4, "desktop": 0, "web": 5}
    assert u["tools"][0] == {"key": "json-formatter", "n": 8, "by": {"vscode": 3, "desktop": 0, "web": 5}}
    assert u["batches"]["web"] == 1
    assert {"key": "vscode:windows", "n": 1} in u["os"]
    assert sum(u["daily"]["vscode"]) == 4
    csv = c.get("/api/stats.csv", headers={"authorization": f"Bearer {TOKEN}"}).text
    assert f"usage,{YESTERDAY},web,tool,json-formatter,5" in csv


def test_tool_key_cap(store, monkeypatch):
    from stats import store as store_mod
    monkeypatch.setitem(store_mod.USAGE_CAP, "tool", 2)
    store.record_usage({"product": "vscode", "version": "1.0.0", "os": "linux",
                        "rows": [(YESTERDAY, "aa", 1), (YESTERDAY, "bb", 1), (YESTERDAY, "cc", 1), (YESTERDAY, "dd", 2)]})
    got = rows(store)
    assert got[(YESTERDAY, "vscode", "tool", "(other)")] == 3


def test_guard_allows_usage_path_only(store):
    c = client()
    assert send(c, batch()).status_code == 204
    for path in ["/api/usage/x", "/api/usages", "/api/usage.json"]:
        assert c.post(path, content=b"{}").status_code == 404, path
